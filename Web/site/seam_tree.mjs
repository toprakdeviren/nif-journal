/**
 * seam_tree.mjs — Pure ms_ui_seam v0.3 double-buffered frame recorder & UIIR node converter.
 *
 * Strictly stateless with respect to Swift @State:
 *   - Swift Runtime is the sole authority for @State, ViewIdentity, ActionRegistry.
 *   - This module only records staged view/mod/value trees during frame_begin..frame_commit,
 *     atomically promotes staged -> committed on frame_commit (with monotonic frameId & seq),
 *     and discards staged on frame_abort without ever touching committed.
 */

export const MS_UI_EVT = Object.freeze({
  TAP: 1,
  SET_BOOL: 2,
  SET_INT: 3,
  SET_DOUBLE: 4,
  SET_STRING: 5,
  HOVER: 6,
  SUBMIT: 7,
  ROW_DELETE: 8,
  ROW_MOVE: 9,
  LONG_PRESS: 10,
  REFRESH: 11,
  TIMER: 12,
});

export const MS_UI_ROLE = Object.freeze({
  ACTION: 2,
});

function cloneNode(raw, nodesMap) {
  const out = {
    nodeType: raw.nodeType, // "view" | "mod" | "value"
    kind: raw.kind,
    ident: raw.ident,       // decimal string of uint64 ident_handle (JSON/structured-clone safe)
    args: raw.args.map((a) =>
      a.kind === "node"
        ? { label: a.label, kind: "node", node: cloneNode(nodesMap.get(a.childHandle), nodesMap) }
        : { ...a },
    ),
    mods: raw.mods.map((mHandle) => cloneNode(nodesMap.get(mHandle), nodesMap)),
    actions: raw.actions.map((a) => ({ ...a })),
    children: raw.children.map((cHandle) => cloneNode(nodesMap.get(cHandle), nodesMap)),
  };
  return out;
}

export function createSeamTreeRecorder() {
  let nextFrameId = 1n;
  let commitSeq = 0;
  let staged = null;
  let committed = null; // { seq, frameId, tree }
  let abortCount = 0;

  function ensureStaged(op) {
    if (!staged) throw new Error(`ms_ui_seam_${op} called outside an active frame`);
    return staged;
  }

  function makeRawNode(handle, nodeType, identHandle, kind) {
    return {
      handle,
      nodeType,
      ident: typeof identHandle === "bigint" ? identHandle.toString() : String(identHandle ?? 0),
      kind: String(kind ?? ""),
      args: [],
      mods: [],
      actions: [],
      children: [],
    };
  }

  return {
    frameBegin() {
      const fid = nextFrameId++;
      staged = {
        frameId: fid,
        nextHandle: 1n,
        nodes: new Map(),
        openStack: [],
        roots: [],
      };
      return fid;
    },

    frameCommit(frameId) {
      if (!staged || staged.frameId !== frameId) {
        return { ok: false, rc: -1 };
      }
      const rootHandle = staged.roots.length > 0 ? staged.roots[0] : null;
      const tree = rootHandle != null ? cloneNode(staged.nodes.get(rootHandle), staged.nodes) : null;
      commitSeq += 1;
      committed = {
        seq: commitSeq,
        frameId: frameId.toString(),
        tree,
      };
      staged = null;
      return { ok: true, rc: 0, committed };
    },

    frameAbort(frameId) {
      if (staged && (frameId == null || staged.frameId === frameId)) {
        staged = null;
        abortCount += 1;
        return true;
      }
      return false;
    },

    beginView(identHandle, kind) {
      const f = ensureStaged("begin_view");
      const h = f.nextHandle++;
      const node = makeRawNode(h, "view", identHandle, kind);
      f.nodes.set(h, node);
      if (f.openStack.length > 0) {
        const parent = f.nodes.get(f.openStack[f.openStack.length - 1]);
        parent.children.push(h);
      } else {
        f.roots.push(h);
      }
      f.openStack.push(h);
      return h;
    },

    beginMod(recvHandle, name) {
      const f = ensureStaged("begin_mod");
      const recv = f.nodes.get(recvHandle);
      if (!recv) throw new Error(`ms_ui_seam_begin_mod: unknown recvHandle ${recvHandle}`);
      const h = f.nextHandle++;
      const mod = makeRawNode(h, "mod", 0n, name);
      f.nodes.set(h, mod);
      recv.mods.push(h);
      f.openStack.push(h);
      return h;
    },

    beginValue(identHandle, kind) {
      const f = ensureStaged("begin_value");
      const h = f.nextHandle++;
      const val = makeRawNode(h, "value", identHandle, kind);
      f.nodes.set(h, val);
      f.openStack.push(h);
      return h;
    },

    end(handle) {
      const f = ensureStaged("end");
      if (!f.nodes.has(handle)) {
        throw new Error(`ms_ui_seam_end: unknown handle ${handle}`);
      }
      const top = f.openStack[f.openStack.length - 1];
      if (top === handle) {
        f.openStack.pop();
      } else {
        const idx = f.openStack.lastIndexOf(handle);
        if (idx >= 0) f.openStack.splice(idx, 1);
      }
    },

    argStr(h, label, value) {
      const f = ensureStaged("arg_str");
      const n = f.nodes.get(h);
      if (!n) throw new Error(`ms_ui_seam_arg_str: unknown handle ${h}`);
      n.args.push({ label: label || null, kind: "string", value: String(value ?? "") });
    },

    argInt(h, label, value) {
      const f = ensureStaged("arg_int");
      const n = f.nodes.get(h);
      if (!n) throw new Error(`ms_ui_seam_arg_int: unknown handle ${h}`);
      n.args.push({ label: label || null, kind: "int", value: Number(value) });
    },

    argBool(h, label, value) {
      const f = ensureStaged("arg_bool");
      const n = f.nodes.get(h);
      if (!n) throw new Error(`ms_ui_seam_arg_bool: unknown handle ${h}`);
      n.args.push({ label: label || null, kind: "bool", value: Boolean(value) });
    },

    argDbl(h, label, value) {
      const f = ensureStaged("arg_dbl");
      const n = f.nodes.get(h);
      if (!n) throw new Error(`ms_ui_seam_arg_dbl: unknown handle ${h}`);
      n.args.push({ label: label || null, kind: "float", value: Number(value) });
    },

    argNode(h, label, childHandle) {
      const f = ensureStaged("arg_node");
      const n = f.nodes.get(h);
      if (!n) throw new Error(`ms_ui_seam_arg_node: unknown handle ${h}`);
      if (!f.nodes.has(childHandle)) {
        throw new Error(`ms_ui_seam_arg_node: unknown childHandle ${childHandle}`);
      }
      n.args.push({ label: label || null, kind: "node", childHandle });
    },

    argAction(h, label, role, actionId) {
      const f = ensureStaged("arg_action");
      const n = f.nodes.get(h);
      if (!n) throw new Error(`ms_ui_seam_arg_action: unknown handle ${h}`);
      n.actions.push({
        label: label || null,
        role: Number(role),
        actionId: typeof actionId === "bigint" ? actionId.toString() : String(actionId),
      });
    },

    getCommitted() {
      return committed;
    },

    getStats() {
      return {
        commitSeq,
        abortCount,
        hasStaged: staged !== null,
        hasCommitted: committed !== null,
      };
    },
  };
}

/**
 * Pure conversion: committed ms_ui_seam v0.3 SeamNode -> standard UIIR JSON node.
 *
 * Zero private UIIR assumptions; produces the standard { kind, id, args, mods, children, handlerId? }
 * document shape accepted by kavak/uiir-renderer's mount() / setProgram().
 */
function parseGridItemsSpec(specStr) {
  if (!specStr || typeof specStr !== "string") return null;
  const parts = specStr.split(";").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  return parts.map((p) => {
    const segs = p.split(":");
    const kind = segs[0];
    if (kind === "fixed") {
      const val = Number(segs[1]);
      return {
        __swiftType: "GridItem",
        size: { __swiftType: "GridItem.Size", kind: "fixed", value: Number.isFinite(val) ? val : 0 },
        spacing: null,
        alignment: null,
      };
    }
    if (kind === "adaptive") {
      const mn = Number(segs[1]);
      const mx = segs[2] === "inf" ? Infinity : Number(segs[2]);
      return {
        __swiftType: "GridItem",
        size: {
          __swiftType: "GridItem.Size",
          kind: "adaptive",
          minimum: Number.isFinite(mn) ? mn : 10,
          maximum: Number.isFinite(mx) ? mx : Infinity,
        },
        spacing: null,
        alignment: null,
      };
    }
    const mn = Number(segs[1]);
    const mx = segs[2] === "inf" ? Infinity : Number(segs[2]);
    return {
      __swiftType: "GridItem",
      size: {
        __swiftType: "GridItem.Size",
        kind: "flexible",
        minimum: Number.isFinite(mn) ? mn : 10,
        maximum: Number.isFinite(mx) ? mx : Infinity,
      },
      spacing: null,
      alignment: null,
    };
  });
}

function splitColorList(spec) {
  if (!spec || typeof spec !== "string") return [];
  const out = [];
  let cur = "";
  let depth = 0;
  for (let i = 0; i < spec.length; i++) {
    const ch = spec[i];
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "," && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseCanvasDrawSpec(spec) {
  if (!spec || typeof spec !== "string") return [];
  const parseShape = (raw) => {
    if (!raw) return null;
    if (raw.startsWith("rect:")) {
      const p = raw.slice(5).split(":").map(Number);
      return { type: "rect", x: p[0] || 0, y: p[1] || 0, w: p[2] || 0, h: p[3] || 0, r: p[4] || 0 };
    }
    if (raw.startsWith("ellipse:")) {
      const p = raw.slice(8).split(":").map(Number);
      return { type: "ellipse", x: p[0] || 0, y: p[1] || 0, w: p[2] || 0, h: p[3] || 0 };
    }
    if (raw.startsWith("path:")) {
      const cmds = raw.slice(5).split(";").filter(Boolean).map((tok) => {
        const p = tok.split(",");
        if (p[0] === "M") return { op: "move", x: Number(p[1]) || 0, y: Number(p[2]) || 0 };
        if (p[0] === "L") return { op: "line", x: Number(p[1]) || 0, y: Number(p[2]) || 0 };
        if (p[0] === "Q") return { op: "quad", cx: Number(p[1]) || 0, cy: Number(p[2]) || 0, x: Number(p[3]) || 0, y: Number(p[4]) || 0 };
        if (p[0] === "C") return { op: "curve", cx1: Number(p[1]) || 0, cy1: Number(p[2]) || 0, cx2: Number(p[3]) || 0, cy2: Number(p[4]) || 0, x: Number(p[5]) || 0, y: Number(p[6]) || 0 };
        if (p[0] === "Z") return { op: "close" };
        return null;
      }).filter(Boolean);
      return { type: "path", commands: cmds };
    }
    return null;
  };
  const out = [];
  for (const line of spec.split("\n")) {
    if (!line) continue;
    const parts = line.split("|");
    if (parts[0] === "fill" && parts.length >= 3) {
      out.push({ op: "fill", color: parts[1] || "label", shape: parseShape(parts.slice(2).join("|")) });
    } else if (parts[0] === "stroke" && parts.length >= 4) {
      out.push({ op: "stroke", color: parts[1] || "label", lineWidth: Number(parts[2]) || 1, shape: parseShape(parts.slice(3).join("|")) });
    } else if (parts[0] === "text" && parts.length >= 5) {
      out.push({ op: "text", color: parts[1] || "label", x: Number(parts[2]) || 0, y: Number(parts[3]) || 0, value: parts.slice(4).join("|") });
    }
  }
  return out;
}

export function seamTreeToUiir(seamNode) {
  if (!seamNode) return null;

  const isGrid = seamNode.kind === "LazyVGrid" || seamNode.kind === "LazyHGrid";
  const isGradient =
    seamNode.kind === "LinearGradient" ||
    seamNode.kind === "RadialGradient" ||
    seamNode.kind === "AngularGradient" ||
    seamNode.kind === "EllipticalGradient" ||
    seamNode.kind === "MeshGradient";
  const gridTrackLabel = seamNode.kind === "LazyHGrid" ? "rows" : "columns";
  const rawGridItems = isGrid
    ? (seamNode.args || []).find((a) => a.label === "gridItems" && a.kind === "string")?.value
    : null;
  const parsedGridItems = rawGridItems ? parseGridItemsSpec(rawGridItems) : null;

  const uiirArgs = [];
  let minValArg = null;
  let maxValArg = null;
  let slotKind = null;
  let canvasDraw = null;
  for (const a of seamNode.args || []) {
    const normLabel = a.label && String(a.label).length > 0 ? String(a.label) : null;
    if (normLabel === "_slot" && a.kind === "string") {
      slotKind = String(a.value);
      // Keep _slot arg for Android Compose backwards compatibility while also emitting node.slot.
      uiirArgs.push({ label: "_slot", kind: "string", value: slotKind });
      continue;
    }
    if (seamNode.kind === "Canvas" && normLabel === "draw" && a.kind === "string") {
      canvasDraw = parseCanvasDrawSpec(a.value);
      continue;
    }
    if (isGradient && normLabel === "colors" && a.kind === "string") {
      uiirArgs.push({ label: "colors", kind: "array", value: splitColorList(a.value) });
      continue;
    }
    if (parsedGridItems && normLabel === gridTrackLabel) {
      uiirArgs.push({ label: gridTrackLabel, kind: "array", value: parsedGridItems });
      continue;
    }
    if (normLabel === "minValue" && (a.kind === "float" || a.kind === "int")) {
      minValArg = Number(a.value);
    } else if (normLabel === "maxValue" && (a.kind === "float" || a.kind === "int")) {
      maxValArg = Number(a.value);
    }
    if (a.kind === "node") {
      uiirArgs.push({ label: normLabel, kind: "node", value: seamTreeToUiir(a.node) });
    } else if (a.kind === "float") {
      const fv = Number(a.value);
      uiirArgs.push({ label: normLabel, kind: "float", value: Number.isFinite(fv) ? (fv === 0 ? 0 : fv) : null });
    } else {
      uiirArgs.push({ label: normLabel, kind: a.kind, value: a.value });
    }
  }
  if (
    (seamNode.kind === "Stepper" || seamNode.kind === "Gauge" || seamNode.kind === "Slider") &&
    minValArg !== null &&
    maxValArg !== null &&
    !uiirArgs.some((a) => a.label === "in")
  ) {
    uiirArgs.push({ label: "in", kind: "range", lower: minValArg, upper: maxValArg });
  }

  const normalizeActions = (actions) => {
    if (!actions || actions.length === 0) return null;
    const primary = actions.find((a) => a.role === MS_UI_ROLE.ACTION) || actions[0];
    return {
      handlerId: String(primary.actionId),
      actions: actions.map((a) => ({
        label: a.label && String(a.label).length > 0 ? String(a.label) : null,
        role: Number(a.role),
        actionId: String(a.actionId),
      })),
    };
  };

  const uiirMods = (seamNode.mods || []).map((m) => {
    const modObj = {
      kind: m.kind,
      args: (m.args || []).map((a) => {
        const nl = a.label && String(a.label).length > 0 ? String(a.label) : null;
        if (a.kind === "node") return { label: nl, kind: "node", value: seamTreeToUiir(a.node) };
        if (a.kind === "float") {
          const fv = Number(a.value);
          return { label: nl, kind: "float", value: Number.isFinite(fv) ? (fv === 0 ? 0 : fv) : null };
        }
        return { label: nl, kind: a.kind, value: a.value };
      }),
    };
    if (m.children && m.children.length > 0) {
      const convertedKids = m.children.map(seamTreeToUiir);
      modObj.content = convertedKids.length === 1
        ? convertedKids[0]
        : { kind: "Group", id: `${seamNode.ident}:mod:${m.kind}`, args: [], mods: [], children: convertedKids };
      modObj.children = convertedKids;
    }
    const normActs = normalizeActions(m.actions);
    if (normActs) {
      modObj.handlerId = normActs.handlerId;
      modObj.actions = normActs.actions;
    }
    return modObj;
  });

  const uiirNode = {
    kind: seamNode.kind,
    id: `seam:${seamNode.ident}`,
    ident: String(seamNode.ident),
    args: uiirArgs,
    mods: uiirMods,
    children: (seamNode.children || []).map(seamTreeToUiir),
  };
  if (slotKind) {
    uiirNode.slot = { kind: slotKind };
  }
  if (canvasDraw && canvasDraw.length > 0) {
    uiirNode.draw = canvasDraw;
  }

  // Primary action (e.g. Button tap) + full actions array preserving labels and roles.
  const normActs = normalizeActions(seamNode.actions);
  if (normActs) {
    uiirNode.handlerId = normActs.handlerId;
    uiirNode.actions = normActs.actions;
  }

  return uiirNode;
}
