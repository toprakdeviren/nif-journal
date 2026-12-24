/**
 * app_worker.mjs — Phase 4d.2: Isolated SwiftUI App WASM Worker + ms_ui_seam v0.3 Host.
 *
 * Runs compiled app.wasm + stdlib.wasm off the main thread.
 * Swift Runtime inside this Worker is the SOLE authority for @State, ViewIdentity,
 * ActionRegistry, and view lifecycle.
 *
 * Protocol (Main <-> App Worker):
 *   -> { type: "start", sessionId, appWasmBuffer, stdlibWasmBuffer }
 *   <- { type: "started", sessionId, title, heapTelemetryAvailable }
 *   <- { type: "frame", sessionId, seq, frameId, title, wasmMemoryBytes, wasmHeapLiveBytes, heapTelemetryAvailable, tree }   (ONLY on frame_commit, sampled after onFrame() returns)
 *   <- { type: "stdout", sessionId, text }
 *   -> { type: "event", sessionId, eventSeq?, actionId, kind, iVal?, bVal?, dVal?, sVal? }
 *   <- { type: "event_ack", sessionId, eventSeq, actionId, redrawRequested }
 *   -> { type: "stop", sessionId }
 *   <- { type: "stopped", sessionId, stats }
 */
import { createSeamTreeRecorder } from "./seam_tree.mjs";
import { createWasmOsSeams } from "./wasm_os_seams.mjs";

const dec = new TextDecoder("utf-8");
const enc = new TextEncoder();

class SeamRunLoopSuspend extends Error {
  constructor() {
    super("SEAM_RUN_LOOP_SUSPEND");
    this.isSeamSuspend = true;
  }
}

function readCStr(memory, ptr) {
  if (!ptr) return "";
  const u8 = new Uint8Array(memory.buffer);
  let end = ptr;
  while (end < u8.length && u8[end] !== 0) end++;
  return dec.decode(u8.subarray(ptr, end));
}

export function createAppWorkerHandler(post) {
  let state = null; // Active session state

  function stopSession(expectedSessionId, emitAck = true) {
    if (!state) {
      if (emitAck) {
        post({ type: "stopped", sessionId: expectedSessionId ?? null, stats: null });
      }
      return;
    }
    const sid = state.sessionId;
    const stats = {
      ...state.recorder.getStats(),
      eventsProcessed: state.eventsProcessed,
      redrawsRequested: state.redrawsRequested,
      wasmMemoryBytes: state.memory ? state.memory.buffer.byteLength : 0,
      wasmHeapLiveBytes: sampleHeapLiveBytes(state),
      heapTelemetryAvailable: state.heapLiveBytesFn !== null,
    };
    state.stopped = true;
    state.eventQueue.length = 0;
    state = null;
    if (emitAck) {
      post({ type: "stopped", sessionId: sid, stats });
    }
  }

  function sampleHeapLiveBytes(s) {
    if (!s || !s.heapLiveBytesFn) return null;
    const raw = s.heapLiveBytesFn();
    if (typeof raw === "bigint") return Number(raw);
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return raw < 0 ? raw >>> 0 : raw;
    }
    return null;
  }

  function emitCommittedFrame(s) {
    const committed = s.recorder.getCommitted();
    if (!committed) return;
    const scrollTo = s.pendingScrollTo;
    s.pendingScrollTo = null;
    const animation = s.pendingAnimation;
    s.pendingAnimation = null;
    post({
      type: "frame",
      sessionId: s.sessionId,
      seq: committed.seq,
      frameId: committed.frameId,
      title: s.title,
      wasmMemoryBytes: s.memory ? s.memory.buffer.byteLength : 0,
      wasmHeapLiveBytes: sampleHeapLiveBytes(s),
      heapTelemetryAvailable: s.heapLiveBytesFn !== null,
      preferredScheme: s.preferredScheme,
      scrollTo,
      animation,
      geoConverged: s.geoConverged,
      tree: committed.tree,
    });
  }

  function runOnFrame(s) {
    s.inOnFrame = true;
    s.pendingFrameCommit = false;
    let threw = false;
    try {
      s.onFrame();
    } catch (err) {
      threw = true;
      throw err;
    } finally {
      s.inOnFrame = false;
      if (threw) s.pendingFrameCommit = false;
    }
    // Measure WASM memory & live heap bytes only AFTER onFrame() completely
    // returns, so Swift frame-scoped temporaries and post-commit cleanup finish.
    if (s.pendingFrameCommit && !s.stopped) {
      s.pendingFrameCommit = false;
      emitCommittedFrame(s);
    }
  }

  function drainEventQueue(s) {
    if (!s || s.stopped || s.draining) return;
    s.draining = true;
    try {
      while (!s.stopped && s.eventQueue.length > 0) {
        const ev = s.eventQueue.shift();
        s.redrawRequestedThisEvent = false;

        // Allocate optional string payload in WASM memory if provided.
        let sPtr = 0;
        if (ev.sVal && typeof ev.sVal === "string" && ev.sVal.length > 0 && s.mallocFn) {
          const bytes = enc.encode(ev.sVal);
          sPtr = s.mallocFn(bytes.length + 1);
          if (sPtr) {
            const u8 = new Uint8Array(s.memory.buffer);
            u8.set(bytes, sPtr);
            u8[sPtr + bytes.length] = 0;
          }
        }

        try {
          const actionIdBig = BigInt(ev.actionId);
          const kind = Number(ev.kind) | 0;
          const iVal = BigInt(ev.iVal ?? 0);
          const bVal = ev.bVal ? 1 : 0;
          const dVal = Number(ev.dVal ?? 0.0);
          s.onEvent(actionIdBig, kind, iVal, bVal, dVal, sPtr);
        } finally {
          if (sPtr && s.freeFn) s.freeFn(sPtr);
        }

        s.eventsProcessed += 1;
        const requested = s.redrawRequestedThisEvent;

        // Deterministic event -> redraw ordering:
        // If the event requested a redraw, execute onFrame() synchronously before
        // acknowledging the event and before processing the next queued event.
        if (requested && !s.stopped) {
          s.redrawRequestedThisEvent = false;
          runOnFrame(s);
        }

        post({
          type: "event_ack",
          sessionId: s.sessionId,
          eventSeq: ev.eventSeq ?? 0,
          actionId: String(ev.actionId),
          redrawRequested: requested,
        });
      }
    } finally {
      s.draining = false;
    }
  }

  async function startSession(msg) {
    // Cleanly tear down any previous session before starting a new one.
    if (state) stopSession(state.sessionId, false);

    const sessionId = msg.sessionId ?? 1;
    const appBytes = new Uint8Array(msg.appWasmBuffer);
    const stdlibBytes = new Uint8Array(msg.stdlibWasmBuffer);

    const memory = new WebAssembly.Memory({ initial: 256, maximum: 4096 });
    const recorder = createSeamTreeRecorder();
    const s = {
      sessionId,
      memory,
      recorder,
      title: "",
      onFrame: null,
      onEvent: null,
      onTask: null,
      mallocFn: null,
      freeFn: null,
      heapLiveBytesFn: null,
      inOnFrame: false,
      pendingFrameCommit: false,
      stopped: false,
      draining: false,
      redrawRequestedThisEvent: false,
      eventsProcessed: 0,
      redrawsRequested: 0,
      eventQueue: [],
      appTable: null,
      geoRects: new Map(),
      geoPassCount: 0,
      geoConverged: true,
      preferredScheme: 0,
      pendingScrollTo: null,
      pendingAnimation: null,
    };
    state = s;

    const wasi = {
      fd_write(fd, iovs, iovsLen, nwritten) {
        const dv = new DataView(memory.buffer);
        const u8 = new Uint8Array(memory.buffer);
        let written = 0;
        let chunk = "";
        for (let i = 0; i < iovsLen; i++) {
          const ptr = dv.getUint32(iovs + i * 8, true);
          const len = dv.getUint32(iovs + i * 8 + 4, true);
          if (fd === 1 || fd === 2) {
            chunk += dec.decode(u8.subarray(ptr, ptr + len));
          }
          written += len;
        }
        dv.setUint32(nwritten, written, true);
        if (chunk.length > 0) {
          post({ type: "stdout", sessionId, text: chunk });
        }
        return 0;
      },
      fd_read: () => 0,
      fd_close: () => 0,
      fd_seek: () => 0,
      fd_fdstat_get: () => 0,
      fd_prestat_get: () => 8,
      fd_prestat_dir_name: () => 8,
      environ_sizes_get(c, b) {
        const dv = new DataView(memory.buffer);
        dv.setUint32(c, 0, true);
        dv.setUint32(b, 0, true);
        return 0;
      },
      environ_get: () => 0,
      args_sizes_get(c, b) {
        const dv = new DataView(memory.buffer);
        dv.setUint32(c, 0, true);
        dv.setUint32(b, 0, true);
        return 0;
      },
      args_get: () => 0,
      clock_time_get(_id, _prec, out) {
        new DataView(memory.buffer).setBigUint64(out, BigInt(Date.now()) * 1000000n, true);
        return 0;
      },
      proc_exit(code) {
        throw new Error(`proc_exit(${code})`);
      },
      random_get(buf, len) {
        const u8 = new Uint8Array(memory.buffer, buf, len);
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
          crypto.getRandomValues(u8);
        } else {
          for (let i = 0; i < len; i++) u8[i] = (i * 37) & 0xff;
        }
        return 0;
      },
    };

    const seamHost = {
      ms_ui_seam_frame_begin() {
        return recorder.frameBegin();
      },
      ms_ui_seam_frame_commit(frameId) {
        const res = recorder.frameCommit(frameId);
        if (res.ok) {
          if (s.inOnFrame) {
            s.pendingFrameCommit = true;
          } else {
            emitCommittedFrame(s);
          }
        }
        return res.rc;
      },
      ms_ui_seam_frame_abort(frameId) {
        recorder.frameAbort(frameId);
        // Strictly DO NOT emit a frame message; committed tree is preserved.
      },
      ms_ui_seam_begin_view(identHandle, kindPtr) {
        return recorder.beginView(identHandle, readCStr(memory, kindPtr));
      },
      ms_ui_seam_begin_mod(recvHandle, namePtr) {
        return recorder.beginMod(recvHandle, readCStr(memory, namePtr));
      },
      ms_ui_seam_begin_value(identHandle, kindPtr) {
        return recorder.beginValue(identHandle, readCStr(memory, kindPtr));
      },
      ms_ui_seam_end(handle) {
        recorder.end(handle);
      },
      ms_ui_seam_arg_str(h, labelPtr, utf8Ptr) {
        recorder.argStr(h, readCStr(memory, labelPtr), readCStr(memory, utf8Ptr));
      },
      ms_ui_seam_arg_int(h, labelPtr, v) {
        recorder.argInt(h, readCStr(memory, labelPtr), v);
      },
      ms_ui_seam_arg_bool(h, labelPtr, v) {
        recorder.argBool(h, readCStr(memory, labelPtr), v);
      },
      ms_ui_seam_arg_dbl(h, labelPtr, v) {
        recorder.argDbl(h, readCStr(memory, labelPtr), v);
      },
      ms_ui_seam_arg_node(h, labelPtr, childH) {
        recorder.argNode(h, readCStr(memory, labelPtr), childH);
      },
      ms_ui_seam_arg_action(h, labelPtr, role, actionId) {
        recorder.argAction(h, readCStr(memory, labelPtr), role, actionId);
      },
      ms_ui_seam_request_redraw() {
        s.redrawsRequested += 1;
        s.redrawRequestedThisEvent = true;
      },
      ms_ui_seam_geo_width(identHandle) {
        const rec = s.geoRects.get(String(identHandle));
        return rec && Number.isFinite(rec.w) && rec.w > 0 ? rec.w : 0.0;
      },
      ms_ui_seam_geo_height(identHandle) {
        const rec = s.geoRects.get(String(identHandle));
        return rec && Number.isFinite(rec.h) && rec.h > 0 ? rec.h : 0.0;
      },
      ms_ui_seam_now() {
        return Date.now() / 1000.0;
      },
      ms_ui_seam_scroll_to(targetIdentHandle) {
        s.pendingScrollTo = String(targetIdentHandle);
      },
      ms_ui_seam_set_preferred_scheme(scheme) {
        s.preferredScheme = Number(scheme) | 0;
      },
      ms_ui_seam_animate(scopeIdentHandle, duration, curve) {
        s.pendingAnimation = {
          scope: String(scopeIdentHandle),
          duration: Number(duration),
          curve: Number(curve) | 0,
        };
      },
      ms_ui_seam_post_ui_task(taskId) {
        if (!s.stopped && s.onTask) {
          queueMicrotask(() => {
            if (!s.stopped && s.onTask) s.onTask(taskId);
          });
        }
      },
      ms_ui_seam_run(titlePtr, onFrameIdx, onEventIdx, onTaskIdx) {
        s.title = readCStr(memory, titlePtr);
        s.onFrame = s.appTable.get(onFrameIdx);
        s.onEvent = s.appTable.get(onEventIdx);
        s.onTask = s.appTable.get(onTaskIdx);
        if (typeof s.onFrame !== "function" || typeof s.onEvent !== "function") {
          throw new Error("ms_ui_seam_run: invalid @convention(c) trampoline indices");
        }
        post({
          type: "started",
          sessionId,
          title: s.title,
          heapTelemetryAvailable: s.heapLiveBytesFn !== null,
        });
        // Render initial frame (seq=1) while _RenderContext.shared.rootRenderer is live.
        runOnFrame(s);
        // Suspend runSwiftUIApp before it clears rootRenderer = nil, keeping
        // the Swift runtime alive for event-driven Worker messages without blocking JS.
        throw new SeamRunLoopSuspend();
      },
    };

    const stdInst = await WebAssembly.instantiate(stdlibBytes, {
      env: { memory, emscripten_notify_memory_growth() {} },
      wasi_snapshot_preview1: wasi,
    });
    const osSeams = createWasmOsSeams(() => memory, { env: { TZ: "UTC" } });
    const stdExports = stdInst.instance.exports;
    const netRequest = (urlP, methodP, hnP, hvP, bodyP, bodyLen, outLenP) => {
      const outP = Number(outLenP) >>> 0;
      try {
        const url = readCStr(memory, Number(urlP) >>> 0);
        if (!url || typeof XMLHttpRequest === "undefined") {
          if (outP) new DataView(memory.buffer).setInt32(outP, 0, true);
          return 0;
        }
        const method = readCStr(memory, Number(methodP) >>> 0) || "GET";
        const hn = readCStr(memory, Number(hnP) >>> 0);
        const hv = readCStr(memory, Number(hvP) >>> 0);
        const n = Number(bodyLen) | 0;
        let body = null;
        if (n > 0) body = new Uint8Array(memory.buffer).slice(Number(bodyP) >>> 0, (Number(bodyP) >>> 0) + n);
        const xhr = new XMLHttpRequest();
        xhr.open(method, url, false);
        xhr.overrideMimeType("text/plain; charset=x-user-defined");
        if (hn) xhr.setRequestHeader(hn, hv);
        xhr.send(body);
        const head = `HTTP/1.1 ${xhr.status} ${xhr.statusText || ""}\r\n${xhr.getAllResponseHeaders() || ""}\r\n`;
        const txt = xhr.responseText || "";
        const headBytes = enc.encode(head);
        const out = new Uint8Array(headBytes.length + txt.length);
        out.set(headBytes, 0);
        for (let i = 0; i < txt.length; i++) out[headBytes.length + i] = txt.charCodeAt(i) & 0xff;
        const ptr = Number(stdExports.malloc(out.length || 1)) >>> 0;
        if (!ptr) { if (outP) new DataView(memory.buffer).setInt32(outP, 0, true); return 0; }
        new Uint8Array(memory.buffer).set(out, ptr);
        if (outP) new DataView(memory.buffer).setInt32(outP, out.length, true);
        return ptr;
      } catch (_) {
        if (outP) new DataView(memory.buffer).setInt32(outP, 0, true);
        return 0;
      }
    };
    const baseAppEnv = {
      ...stdExports,
      memory,
      emscripten_notify_memory_growth() {},
      __ms_step() {},
      __ms_enter() {},
      __ms_exit() {},
      __ms_flush() {},
      __ms_net_request: netRequest,
      calloc(n, sz) {
        const total = (Number(n) * Number(sz)) >>> 0;
        const p = stdExports.malloc(total);
        if (p && total) new Uint8Array(memory.buffer, p, total).fill(0);
        return p;
      },
      ...osSeams,
      ...seamHost,
    };
    const appEnv = new Proxy(baseAppEnv, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return () => 0;
      },
    });
    const appInst = await WebAssembly.instantiate(appBytes, {
      env: appEnv,
      stdlib: stdExports,
      wasi_snapshot_preview1: wasi,
    });

    s.appTable = appInst.instance.exports.__indirect_function_table;
    s.mallocFn = stdInst.instance.exports.malloc || null;
    s.freeFn = stdInst.instance.exports.free || null;
    s.heapLiveBytesFn =
      typeof stdInst.instance.exports.__ms_heap_live_bytes === "function"
        ? stdInst.instance.exports.__ms_heap_live_bytes
        : null;

    try {
      appInst.instance.exports._start();
      // If a non-UI app exited normally without calling ms_ui_seam_run:
      post({ type: "exited", sessionId, code: 0 });
    } catch (err) {
      if (err && err.isSeamSuspend) {
        // Expected: SwiftUI run loop is now live and awaiting events.
        return;
      }
      throw err;
    }
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    const { type, sessionId } = msg;

    try {
      if (type === "start") {
        await startSession(msg);
        return;
      }

      if (type === "event") {
        // Ignore stale-session events deterministically.
        if (!state || state.stopped || (sessionId != null && sessionId !== state.sessionId)) {
          return;
        }
        state.geoPassCount = 0;
        state.geoConverged = true;
        state.eventQueue.push(msg);
        drainEventQueue(state);
        return;
      }

      if (type === "geometry") {
        // Host reports measured GeometryReader / Canvas rects after layout.
        // Protected by 0.5pt epsilon + MAX_GEO_PASSES=3 convergence guard against infinite layout loops.
        if (!state || state.stopped || (sessionId != null && sessionId !== state.sessionId)) {
          return;
        }
        if (msg.viewportResize) {
          state.geoPassCount = 0;
          state.geoConverged = true;
        }
        const MAX_GEO_PASSES = 3;
        const EPS = 0.5;
        const rects = msg.rects && typeof msg.rects === "object" ? msg.rects : {};
        let changed = false;
        for (const [k, v] of Object.entries(rects)) {
          if (!v || typeof v !== "object") continue;
          const w = Number(v.w);
          const h = Number(v.h);
          if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue;
          const prev = state.geoRects.get(String(k));
          if (!prev || Math.abs(prev.w - w) > EPS || Math.abs(prev.h - h) > EPS) {
            changed = true;
          }
        }
        if (!changed) {
          state.geoConverged = true;
          post({ type: "geometry_ack", sessionId: state.sessionId, redraw: false, converged: true, passes: state.geoPassCount });
          return;
        }
        if (state.geoPassCount >= MAX_GEO_PASSES) {
          state.geoConverged = false;
          post({ type: "geometry_ack", sessionId: state.sessionId, redraw: false, converged: false, passes: state.geoPassCount });
          return;
        }
        for (const [k, v] of Object.entries(rects)) {
          if (!v || typeof v !== "object") continue;
          const w = Number(v.w);
          const h = Number(v.h);
          if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
            state.geoRects.set(String(k), { w, h });
          }
        }
        state.geoPassCount += 1;
        state.geoConverged = true;
        runOnFrame(state);
        post({ type: "geometry_ack", sessionId: state.sessionId, redraw: true, converged: true, passes: state.geoPassCount });
        return;
      }

      if (type === "stop") {
        if (state && sessionId != null && sessionId !== state.sessionId) {
          return;
        }
        stopSession(sessionId, true);
        return;
      }

      throw new Error(`Unknown App Worker message type: ${String(type)}`);
    } catch (err) {
      post({
        type: "error",
        sessionId: state ? state.sessionId : sessionId ?? null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    handleMessage,
    getStateForTest() {
      return state;
    },
  };
}

// Auto-bind when loaded directly as a browser DedicatedWorkerGlobalScope.
if (
  typeof self !== "undefined" &&
  typeof self.postMessage === "function" &&
  typeof document === "undefined"
) {
  const { handleMessage } = createAppWorkerHandler((msg, transfer) =>
    self.postMessage(msg, transfer || []),
  );
  self.addEventListener("message", (ev) => {
    void handleMessage(ev.data);
  });
}
