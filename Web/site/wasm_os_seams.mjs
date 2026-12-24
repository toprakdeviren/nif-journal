/**
 * wasm_os_seams.mjs — Browser/Node WASM host adapters for ASF OS seams (v1).
 *
 * Implements ONLY low-level platform services matching ASF `seam/ms_*.h`:
 *   - ms_time   : wall clock, monotonic uptime, IANA timezone, 1/1 timebase
 *   - ms_text   : printf-style int/double formatting & base/double parsing
 *   - ms_fs     : in-memory virtual POSIX filesystem (MEMFS) for browser/WASM
 *   - ms_proc   : page size, env map, virtual pid/hostname; spawn/pipe -> UNSUPPORTED
 *   - ms_thread : single-threaded WASM reporting (available=0, spawn -> UNSUPPORTED)
 *   - ms_net    : raw POSIX sockets -> UNSUPPORTED (never fake success)
 *
 * Zero Swift framework logic is re-implemented here. Every unsupported OS capability
 * returns MS_FS_E_UNSUPPORTED (-10) explicitly.
 */

export const MS_FS_OK = 0;
export const MS_FS_E_NOENT = -1;
export const MS_FS_E_EXIST = -2;
export const MS_FS_E_NOTDIR = -3;
export const MS_FS_E_ISDIR = -4;
export const MS_FS_E_NOTEMPTY = -5;
export const MS_FS_E_ACCES = -6;
export const MS_FS_E_INVAL = -7;
export const MS_FS_E_BADF = -8;
export const MS_FS_E_IO = -9;
export const MS_FS_E_UNSUPPORTED = -10;

const enc = new TextEncoder();
const dec = new TextDecoder();

function readCString(mem, ptr) {
  if (!ptr) return null;
  const u8 = new Uint8Array(mem.buffer);
  let end = ptr;
  while (end < u8.length && u8[end] !== 0) end++;
  // TextDecoder rejects SharedArrayBuffer views; slice() produces a non-shared copy.
  const slice = (typeof SharedArrayBuffer !== "undefined" && mem.buffer instanceof SharedArrayBuffer)
    ? u8.slice(ptr, end)
    : u8.subarray(ptr, end);
  return dec.decode(slice);
}

function writeCString(mem, ptr, cap, str) {
  const bytes = enc.encode(str);
  if (ptr && cap > 0) {
    const n = Math.min(bytes.length, cap - 1);
    const u8 = new Uint8Array(mem.buffer);
    u8.set(bytes.subarray(0, n), ptr);
    u8[ptr + n] = 0;
  }
  return bytes.length;
}

function normalizePath(cwd, raw) {
  if (!raw || raw.length === 0) return null;
  const combined = raw.startsWith("/") ? raw : `${cwd === "/" ? "" : cwd}/${raw}`;
  const parts = [];
  for (const seg of combined.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

function parentPath(p) {
  if (p === "/") return "/";
  const idx = p.lastIndexOf("/");
  return idx <= 0 ? "/" : p.slice(0, idx);
}

/**
 * Create a WASM import object supplying ASF `seam/ms_*.h` symbols bound to `getMemory()`.
 */
export function createWasmOsSeams(getMemory, options = {}) {
  const envVars = new Map(Object.entries(options.env || {}));
  const hostname = options.hostname || "browser.wasm";
  const startTimeMs = Date.now();
  const startPerfMs = typeof performance !== "undefined" ? performance.now() : 0;

  // In-memory POSIX-like virtual filesystem (MEMFS)
  let cwd = "/";
  const nodes = new Map();
  const nowSec = () => BigInt(Math.floor(Date.now() / 1000));
  nodes.set("/", { kind: "dir", mode: 0o755, mtime: nowSec() });
  nodes.set("/tmp", { kind: "dir", mode: 0o777, mtime: nowSec() });
  nodes.set("/home", { kind: "dir", mode: 0o755, mtime: nowSec() });

  let nextFd = 3;
  const fds = new Map(); // fd -> { path, pos, flags }

  let nextMutex = 1;
  const tlsValues = new Map();
  const mutexes = new Set();

  const dv = () => new DataView(getMemory().buffer);

  return {
    // ── ms_time (seam/ms_time.h) ─────────────────────────────────────────────
    __ms_time_now(outPtr) {
      if (!outPtr) return MS_FS_E_INVAL;
      const ms = Date.now();
      const sec = BigInt(Math.floor(ms / 1000));
      const ns = BigInt((ms % 1000) * 1_000_000);
      const view = dv();
      view.setBigInt64(outPtr, sec, true);
      view.setBigInt64(outPtr + 8, ns, true);
      return MS_FS_OK;
    },
    __ms_time_uptime_ns() {
      const elapsedMs = typeof performance !== "undefined"
        ? Math.max(0, performance.now() - startPerfMs)
        : Math.max(0, Date.now() - startTimeMs);
      return BigInt(Math.floor(elapsedMs * 1_000_000));
    },
    __ms_time_sleep_ns(ns) {
      if (ns <= 0n) return MS_FS_OK;
      // Blocking sleep is unsupported on the browser main thread; report honestly.
      return MS_FS_E_UNSUPPORTED;
    },
    __ms_time_zone_id(source, outPtr, cap) {
      if (source === 0) {
        const tz = envVars.get("TZ");
        if (tz === undefined) return MS_FS_E_NOENT;
        return writeCString(getMemory(), outPtr, cap, tz);
      }
      if (source === 1) {
        try {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (!tz) return MS_FS_E_NOENT;
          return writeCString(getMemory(), outPtr, cap, tz);
        } catch {
          return MS_FS_E_NOENT;
        }
      }
      return MS_FS_E_INVAL;
    },
    __ms_time_timebase(outPtr) {
      if (!outPtr) return MS_FS_E_INVAL;
      const view = dv();
      view.setBigInt64(outPtr, 1n, true);
      view.setBigInt64(outPtr + 8, 1n, true);
      return MS_FS_OK;
    },

    // ── ms_text (seam/ms_text.h) ─────────────────────────────────────────────
    __ms_text_format_int(specPtr, v, outPtr, cap) {
      const spec = readCString(getMemory(), specPtr);
      if (!spec) return MS_FS_E_INVAL;
      const val = typeof v === "bigint" ? v : BigInt(v);
      let s;
      if (spec.endsWith("x")) s = (val < 0n ? BigInt.asUintN(64, val) : val).toString(16);
      else if (spec.endsWith("X")) s = (val < 0n ? BigInt.asUintN(64, val) : val).toString(16).toUpperCase();
      else if (spec.endsWith("o")) s = (val < 0n ? BigInt.asUintN(64, val) : val).toString(8);
      else if (spec.endsWith("u")) s = BigInt.asUintN(64, val).toString(10);
      else s = val.toString(10);
      return writeCString(getMemory(), outPtr, cap, s);
    },
    __ms_text_format_double(specPtr, v, outPtr, cap) {
      const spec = readCString(getMemory(), specPtr);
      if (!spec) return MS_FS_E_INVAL;
      const m = spec.match(/\.(\d+)([fFeEgG])/);
      let s;
      if (m) {
        const prec = Number(m[1]);
        const kind = m[2];
        if (kind === "f" || kind === "F") s = v.toFixed(prec);
        else if (kind === "e") s = v.toExponential(prec);
        else if (kind === "E") s = v.toExponential(prec).toUpperCase();
        else s = v.toPrecision(Math.max(1, prec));
      } else {
        s = String(v);
      }
      return writeCString(getMemory(), outPtr, cap, s);
    },
    __ms_text_parse_int(sPtr, base, outPtr, rangePtr) {
      const s = readCString(getMemory(), sPtr);
      if (!s || !outPtr) return MS_FS_E_INVAL;
      const trimmed = s.trim();
      const radix = base === 0 ? (trimmed.startsWith("0x") || trimmed.startsWith("0X") ? 16 : 10) : base;
      const n = Number.parseInt(trimmed, radix);
      if (!Number.isFinite(n)) return MS_FS_E_INVAL;
      dv().setBigInt64(outPtr, BigInt(n), true);
      if (rangePtr) dv().setInt32(rangePtr, 0, true);
      return MS_FS_OK;
    },
    __ms_text_parse_double(sPtr, outPtr, rangePtr) {
      const s = readCString(getMemory(), sPtr);
      if (!s || !outPtr) return MS_FS_E_INVAL;
      const n = Number.parseFloat(s.trim());
      if (Number.isNaN(n) && s.trim().toLowerCase() !== "nan") return MS_FS_E_INVAL;
      dv().setFloat64(outPtr, n, true);
      if (rangePtr) dv().setInt32(rangePtr, 0, true);
      return MS_FS_OK;
    },

    // ── ms_fs (seam/ms_fs.h — MEMFS subset) ──────────────────────────────────
    __ms_fs_stat(pathPtr, _follow, outPtr) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p || !outPtr) return MS_FS_E_INVAL;
      const nd = nodes.get(p);
      if (!nd) return MS_FS_E_NOENT;
      const view = dv();
      // [0]=kind (1=file,2=dir), [1]=size, [2]=mode, [3]=mtime_s, [4]=mtime_ns
      view.setBigInt64(outPtr, nd.kind === "dir" ? 2n : 1n, true);
      view.setBigInt64(outPtr + 8, BigInt(nd.kind === "file" ? nd.data.length : 0), true);
      view.setBigInt64(outPtr + 16, BigInt(nd.mode), true);
      view.setBigInt64(outPtr + 24, nd.mtime, true);
      view.setBigInt64(outPtr + 32, 0n, true);
      return MS_FS_OK;
    },
    __ms_fs_fsattr() { return MS_FS_E_UNSUPPORTED; },
    __ms_fs_access(pathPtr, _mode) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p) return MS_FS_E_INVAL;
      return nodes.has(p) ? MS_FS_OK : MS_FS_E_NOENT;
    },
    __ms_fs_listdir(pathPtr, outPtr, cap) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p) return MS_FS_E_INVAL;
      const nd = nodes.get(p);
      if (!nd) return MS_FS_E_NOENT;
      if (nd.kind !== "dir") return MS_FS_E_NOTDIR;
      const prefix = p === "/" ? "/" : `${p}/`;
      const names = [];
      for (const k of nodes.keys()) {
        if (k === p || !k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (!rest.includes("/")) names.push(rest);
      }
      names.sort();
      return writeCString(getMemory(), outPtr, cap, names.join("\n"));
    },
    __ms_fs_readlink() { return MS_FS_E_UNSUPPORTED; },
    __ms_fs_realpath(pathPtr, outPtr, cap) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p) return MS_FS_E_INVAL;
      if (!nodes.has(p)) return MS_FS_E_NOENT;
      return writeCString(getMemory(), outPtr, cap, p);
    },
    __ms_fs_mkdir(pathPtr, perm) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p) return MS_FS_E_INVAL;
      if (nodes.has(p)) return MS_FS_E_EXIST;
      const par = nodes.get(parentPath(p));
      if (!par) return MS_FS_E_NOENT;
      if (par.kind !== "dir") return MS_FS_E_NOTDIR;
      nodes.set(p, { kind: "dir", mode: perm || 0o755, mtime: nowSec() });
      return MS_FS_OK;
    },
    __ms_fs_rmdir(pathPtr) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p || p === "/") return MS_FS_E_INVAL;
      const nd = nodes.get(p);
      if (!nd) return MS_FS_E_NOENT;
      if (nd.kind !== "dir") return MS_FS_E_NOTDIR;
      const prefix = `${p}/`;
      for (const k of nodes.keys()) if (k.startsWith(prefix)) return MS_FS_E_NOTEMPTY;
      nodes.delete(p);
      return MS_FS_OK;
    },
    __ms_fs_unlink(pathPtr) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p) return MS_FS_E_INVAL;
      const nd = nodes.get(p);
      if (!nd) return MS_FS_E_NOENT;
      if (nd.kind === "dir") return MS_FS_E_ISDIR;
      nodes.delete(p);
      return MS_FS_OK;
    },
    __ms_fs_rename(fromPtr, toPtr) {
      const f = normalizePath(cwd, readCString(getMemory(), fromPtr));
      const t = normalizePath(cwd, readCString(getMemory(), toPtr));
      if (!f || !t) return MS_FS_E_INVAL;
      const nd = nodes.get(f);
      if (!nd) return MS_FS_E_NOENT;
      if (!nodes.has(parentPath(t))) return MS_FS_E_NOENT;
      nodes.set(t, nd);
      nodes.delete(f);
      return MS_FS_OK;
    },
    __ms_fs_symlink() { return MS_FS_E_UNSUPPORTED; },
    __ms_fs_link() { return MS_FS_E_UNSUPPORTED; },
    __ms_fs_chmod(pathPtr, perm) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      const nd = p ? nodes.get(p) : null;
      if (!nd) return MS_FS_E_NOENT;
      nd.mode = perm;
      return MS_FS_OK;
    },
    __ms_fs_utimes(pathPtr, mtimeS) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      const nd = p ? nodes.get(p) : null;
      if (!nd) return MS_FS_E_NOENT;
      nd.mtime = BigInt(mtimeS);
      return MS_FS_OK;
    },
    __ms_fs_open(pathPtr, flags, perm) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      if (!p) return MS_FS_E_INVAL;
      const creat = (flags & 0x04) !== 0;
      const trunc = (flags & 0x08) !== 0;
      const excl = (flags & 0x10) !== 0;
      let nd = nodes.get(p);
      if (nd && nd.kind === "dir") return MS_FS_E_ISDIR;
      if (nd && creat && excl) return MS_FS_E_EXIST;
      if (!nd) {
        if (!creat) return MS_FS_E_NOENT;
        const par = nodes.get(parentPath(p));
        if (!par || par.kind !== "dir") return MS_FS_E_NOENT;
        nd = { kind: "file", mode: perm || 0o644, mtime: nowSec(), data: new Uint8Array(0) };
        nodes.set(p, nd);
      } else if (trunc) {
        nd.data = new Uint8Array(0);
        nd.mtime = nowSec();
      }
      const fd = nextFd++;
      fds.set(fd, { path: p, pos: 0, flags });
      return fd;
    },
    __ms_fs_close(h) {
      if (!fds.has(h)) return MS_FS_E_BADF;
      fds.delete(h);
      return MS_FS_OK;
    },
    __ms_fs_read(h, bufPtr, cap) {
      const entry = fds.get(h);
      if (!entry) return MS_FS_E_BADF;
      const nd = nodes.get(entry.path);
      if (!nd || nd.kind !== "file") return MS_FS_E_IO;
      const avail = Math.max(0, nd.data.length - entry.pos);
      const n = Math.min(avail, Math.max(0, cap));
      if (n > 0) {
        new Uint8Array(getMemory().buffer).set(nd.data.subarray(entry.pos, entry.pos + n), bufPtr);
        entry.pos += n;
      }
      return n;
    },
    __ms_fs_write(h, bufPtr, len) {
      const entry = fds.get(h);
      if (!entry) return MS_FS_E_BADF;
      const nd = nodes.get(entry.path);
      if (!nd || nd.kind !== "file") return MS_FS_E_IO;
      const n = Math.max(0, len);
      const src = new Uint8Array(getMemory().buffer, bufPtr, n);
      const endPos = entry.pos + n;
      if (endPos > nd.data.length) {
        const grown = new Uint8Array(endPos);
        grown.set(nd.data, 0);
        nd.data = grown;
      }
      nd.data.set(src, entry.pos);
      entry.pos = endPos;
      nd.mtime = nowSec();
      return n;
    },
    __ms_fs_seek(h, offset, whence) {
      const entry = fds.get(h);
      if (!entry) return BigInt(MS_FS_E_BADF);
      const nd = nodes.get(entry.path);
      if (!nd || nd.kind !== "file") return BigInt(MS_FS_E_IO);
      const off = Number(offset);
      let nextPos = whence === 0 ? off : whence === 1 ? entry.pos + off : whence === 2 ? nd.data.length + off : -1;
      if (nextPos < 0) return BigInt(MS_FS_E_INVAL);
      entry.pos = nextPos;
      return BigInt(nextPos);
    },
    __ms_fs_truncate(h, size) {
      const entry = fds.get(h);
      if (!entry) return MS_FS_E_BADF;
      const nd = nodes.get(entry.path);
      if (!nd || nd.kind !== "file") return MS_FS_E_IO;
      const sz = Math.max(0, Number(size));
      const next = new Uint8Array(sz);
      next.set(nd.data.subarray(0, Math.min(sz, nd.data.length)), 0);
      nd.data = next;
      nd.mtime = nowSec();
      return MS_FS_OK;
    },
    __ms_fs_sync(h) { return fds.has(h) ? MS_FS_OK : MS_FS_E_BADF; },
    __ms_fs_cwd(outPtr, cap) { return writeCString(getMemory(), outPtr, cap, cwd); },
    __ms_fs_chdir(pathPtr) {
      const p = normalizePath(cwd, readCString(getMemory(), pathPtr));
      const nd = p ? nodes.get(p) : null;
      if (!nd) return MS_FS_E_NOENT;
      if (nd.kind !== "dir") return MS_FS_E_NOTDIR;
      cwd = p;
      return MS_FS_OK;
    },
    __ms_fs_tempdir(outPtr, cap) { return writeCString(getMemory(), outPtr, cap, "/tmp"); },
    __ms_fs_homedir(outPtr, cap) { return writeCString(getMemory(), outPtr, cap, "/home"); },

    // ── ms_proc (seam/ms_proc.h) ─────────────────────────────────────────────
    __ms_proc_environ(outPtr, cap) {
      const lines = [];
      for (const [k, v] of envVars.entries()) lines.push(`${k}=${v}`);
      return writeCString(getMemory(), outPtr, cap, lines.join("\n"));
    },
    __ms_proc_getenv(namePtr, outPtr, cap) {
      const k = readCString(getMemory(), namePtr);
      if (!k || !envVars.has(k)) return MS_FS_E_NOENT;
      return writeCString(getMemory(), outPtr, cap, envVars.get(k));
    },
    __ms_proc_pid() { return 1n; },
    __ms_proc_exe_path(outPtr, cap) { return writeCString(getMemory(), outPtr, cap, "/app.wasm"); },
    __ms_proc_hostname(outPtr, cap) { return writeCString(getMemory(), outPtr, cap, hostname); },
    __ms_proc_os_version() { return MS_FS_E_UNSUPPORTED; },
    __ms_proc_os_build() { return MS_FS_E_UNSUPPORTED; },
    __ms_proc_hardware(outPtr) {
      if (!outPtr) return MS_FS_E_INVAL;
      const view = dv();
      const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 1;
      view.setBigInt64(outPtr, BigInt(cores), true);
      view.setBigInt64(outPtr + 8, BigInt(getMemory().buffer.byteLength), true);
      return MS_FS_OK;
    },
    __ms_proc_user() { return MS_FS_E_UNSUPPORTED; },
    __ms_proc_uid() { return 0n; },
    __ms_proc_spawn() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_proc_wait() { return MS_FS_E_UNSUPPORTED; },
    __ms_proc_signal() { return MS_FS_E_UNSUPPORTED; },
    __ms_proc_pipe() { return MS_FS_E_UNSUPPORTED; },
    __ms_proc_page_size() { return 65536n; },
    __ms_proc_alloc_good_size(n) { return BigInt(n); },
    __ms_proc_unmap() { return MS_FS_OK; },

    // ── ms_thread (seam/ms_thread.h — honest single-threaded WASM) ───────────
    __ms_thread_available() { return 0; },
    __ms_thread_spawn() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_thread_self() { return 1n; },
    __ms_thread_is_main() { return 1; },
    __ms_mutex_create() { const id = nextMutex++; mutexes.add(id); return BigInt(id); },
    __ms_mutex_lock(m) { return mutexes.has(Number(m)) ? MS_FS_OK : MS_FS_E_INVAL; },
    __ms_mutex_trylock(m) { return mutexes.has(Number(m)) ? MS_FS_OK : MS_FS_E_INVAL; },
    __ms_mutex_unlock(m) { return mutexes.has(Number(m)) ? MS_FS_OK : MS_FS_E_INVAL; },
    __ms_mutex_destroy(m) { return mutexes.delete(Number(m)) ? MS_FS_OK : MS_FS_E_INVAL; },
    __ms_cond_create() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_cond_destroy() { return MS_FS_E_UNSUPPORTED; },
    __ms_cond_signal() { return MS_FS_E_UNSUPPORTED; },
    __ms_cond_wait() { return MS_FS_E_UNSUPPORTED; },
    __ms_cond_broadcast() { return MS_FS_E_UNSUPPORTED; },

    // ── Observation / Synchronization TLS & lock seams ──────────────────────
    __ms_pthread_key_create(keyOutPtr, _dtor) {
      const k = nextMutex++;
      const m = getMemory();
      if (m && keyOutPtr) new DataView(m.buffer).setBigUint64(Number(keyOutPtr), BigInt(k), true);
      return 0;
    },
    __ms_pthread_getspecific(k) { return tlsValues.get(Number(k)) ?? 0; },
    __ms_pthread_setspecific(k, v) { tlsValues.set(Number(k), Number(v)); return 0; },
    __ms_unfair_lock_lock(_p) {},
    __ms_unfair_lock_unlock(_p) {},
    __ms_keypath_eq(a, b) { return Number(a) === Number(b) ? 1 : 0; },
    __ms_keypath_hash(a) { return BigInt(Number(a) >>> 0); },

    // ── ms_net (seam/ms_net.h — raw POSIX sockets unsupported in browser) ────
    __ms_net_resolve() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_socket() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_close() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_shutdown() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_socketpair() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_connect() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_connect_result() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_bind() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_listen() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_accept() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_local_addr() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_peer_addr() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_send() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_recv() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_sendto() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_recvfrom() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_setopt() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_getopt() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_poll() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_readable() { return BigInt(MS_FS_E_UNSUPPORTED); },
    __ms_net_fs_handle() { return MS_FS_E_UNSUPPORTED; },
    __ms_net_os_handle() { return BigInt(MS_FS_E_UNSUPPORTED); },
  };
}
