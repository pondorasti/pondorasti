/**
 * The MCP App behind the Hevy cards (cards.ts): one self-contained page, no network,
 * talking to the host over postMessage JSON-RPC (MCP Apps, protocol 2026-01-26). It
 * renders the tool result's structuredContent by `kind` (routine, plan, workouts) and,
 * for previews, saves through the host with `tools/call` on the tool and arguments the
 * result names. User data only ever reaches the page through textContent.
 *
 * The script avoids template literals so it can live in this one.
 */
export const CARD_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<style>
:root {
  color-scheme: light dark;
  --bg: var(--color-background-primary, light-dark(#ffffff, #1f1f1e));
  --bg2: var(--color-background-secondary, light-dark(#f5f5f3, #2a2a28));
  --fg: var(--color-text-primary, light-dark(#1d1d1b, #f3f2ee));
  --fg2: var(--color-text-secondary, light-dark(#6b6a65, #a8a69f));
  --line: var(--color-border-primary, light-dark(#e4e3de, #3a3936));
  --ok: var(--color-text-success, light-dark(#17803d, #4ade80));
  --bad: var(--color-text-danger, light-dark(#b42318, #f97066));
  --radius: var(--border-radius-md, 8px);
  font-family: var(--font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
  font-size: 14px;
  line-height: 1.45;
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--fg); }
main { padding: 16px; display: grid; gap: 14px; }
.eyebrow { font-size: 12px; color: var(--fg2); letter-spacing: 0.02em; }
h1 { font-size: 18px; margin: 2px 0 0; font-weight: 600; }
h2 { font-size: 15px; margin: 0; font-weight: 600; }
.muted { color: var(--fg2); }
.small { font-size: 12px; }
.notes { color: var(--fg2); font-style: italic; white-space: pre-wrap; }
.stats { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; color: var(--fg2); }
.stats b { color: var(--fg); font-weight: 600; }
ol.exercises { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.exercise { display: grid; gap: 3px; padding-left: 10px; border-left: 2px solid var(--line); }
.exercise.superset { border-left-color: var(--fg2); }
.exercise-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.exercise-title { font-weight: 600; }
.tag { font-size: 11px; color: var(--fg2); border: 1px solid var(--line); border-radius: 999px; padding: 0 6px; }
.sets { display: grid; grid-template-columns: 22px 1fr; gap: 1px 8px; font-variant-numeric: tabular-nums; }
.set-label { color: var(--fg2); text-align: right; }
.set-label.warmup { color: #d08700; }
.set-label.failure { color: var(--bad); }
.set-label.dropset { color: #6f5bd6; }
.box { border: 1px solid var(--line); border-radius: var(--radius); padding: 12px; display: grid; gap: 10px; }
details.box > summary { cursor: pointer; list-style: none; display: flex; justify-content: space-between; gap: 8px; }
details.box > summary::-webkit-details-marker { display: none; }
details.box > summary::after { content: "+"; color: var(--fg2); }
details.box[open] > summary::after { content: "\\2212"; }
.footer { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
button {
  font: inherit; font-weight: 600; border: 0; border-radius: var(--radius); padding: 8px 14px;
  background: var(--fg); color: var(--bg); cursor: pointer;
}
button:disabled { opacity: 0.55; cursor: default; }
button.done { background: var(--bg2); color: var(--ok); opacity: 1; }
.status.error { color: var(--bad); }
</style>
</head>
<body>
<main id="root"><p class="muted">Loading…</p></main>
<script>
(function () {
  var root = document.getElementById("root");
  var context = { locale: undefined, timeZone: undefined };
  var nextId = 1;
  var pending = {};

  function send(message) { window.parent.postMessage(message, "*"); }
  function request(method, params) {
    var id = nextId++;
    send({ jsonrpc: "2.0", id: id, method: method, params: params });
    return new Promise(function (resolve, reject) { pending[id] = { resolve: resolve, reject: reject }; });
  }
  function notify(method, params) { send({ jsonrpc: "2.0", method: method, params: params }); }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.method === undefined && message.id !== undefined) {
      var waiting = pending[message.id];
      if (!waiting) return;
      delete pending[message.id];
      if (message.error) waiting.reject(new Error(message.error.message || "Request failed"));
      else waiting.resolve(message.result);
      return;
    }
    var reply = message.id !== undefined;
    if (message.method === "ui/notifications/tool-result") render(message.params || {});
    else if (message.method === "ui/notifications/host-context-changed") applyContext(message.params || {});
    else if (reply && (message.method === "ui/resource-teardown" || message.method === "ping")) {
      send({ jsonrpc: "2.0", id: message.id, result: {} });
    } else if (reply) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found" } });
    }
  });

  function applyContext(ctx) {
    if (ctx.theme === "light" || ctx.theme === "dark") document.documentElement.style.colorScheme = ctx.theme;
    var variables = ctx.styles && ctx.styles.variables;
    if (variables) {
      Object.keys(variables).forEach(function (name) {
        if (variables[name] != null) document.documentElement.style.setProperty(name, variables[name]);
      });
    }
    var fonts = ctx.styles && ctx.styles.css && ctx.styles.css.fonts;
    if (typeof fonts === "string") {
      var style = document.createElement("style");
      style.textContent = fonts;
      document.head.appendChild(style);
    }
    if (ctx.locale) context.locale = ctx.locale;
    if (ctx.timeZone) context.timeZone = ctx.timeZone;
  }

  var lastHeight = 0;
  new ResizeObserver(function () {
    var height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (height === lastHeight) return;
    lastHeight = height;
    notify("ui/notifications/size-changed", { width: document.documentElement.scrollWidth, height: height });
  }).observe(document.body);

  request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "hevy-card", version: "1.0.0" },
    appCapabilities: {}
  }).then(function (result) {
    applyContext((result && result.hostContext) || {});
  }, function () {}).then(function () {
    notify("ui/notifications/initialized", {});
  });

  // ---- building blocks ----

  function el(tag, className, children) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.append(typeof child === "object" ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function trim(value) { return String(Math.round(value * 10) / 10); }
  function weight(kg, unit) { return unit === "lb" ? trim(kg * 2.20462) + " lb" : trim(kg) + " kg"; }
  function clock(seconds) {
    var h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.round(seconds % 60);
    var mm = h ? String(m).padStart(2, "0") : String(m);
    return (h ? h + ":" : "") + mm + ":" + String(s).padStart(2, "0");
  }
  function distance(meters) { return meters >= 1000 ? trim(meters / 1000) + " km" : meters + " m"; }

  function setText(set, unit) {
    var parts = [];
    var load = set.weight_kg != null ? weight(set.weight_kg, unit) : null;
    var reps = set.rep_range && set.rep_range.start != null
      ? set.rep_range.start + (set.rep_range.end != null && set.rep_range.end !== set.rep_range.start ? "–" + set.rep_range.end : "") + " reps"
      : set.reps != null ? set.reps + " reps" : null;
    if (load && reps) parts.push(load + " × " + reps);
    else if (load) parts.push(load);
    else if (reps) parts.push(reps);
    if (set.duration_seconds != null) parts.push(clock(set.duration_seconds));
    if (set.distance_meters != null) parts.push(distance(set.distance_meters));
    if (set.custom_metric != null) parts.push(set.custom_metric + " floors/steps");
    var text = parts.join(" · ") || "—";
    if (set.rpe != null) text += " @ RPE " + set.rpe;
    return text;
  }

  function supersetLetters(exercises) {
    var letters = {}, next = 0;
    exercises.forEach(function (exercise) {
      var id = exercise.superset_id;
      if (id != null && letters[id] === undefined) letters[id] = String.fromCharCode(65 + next++);
    });
    return letters;
  }

  function exerciseList(exercises, unit) {
    var letters = supersetLetters(exercises);
    return el("ol", "exercises", exercises.map(function (exercise) {
      var counter = 0;
      var sets = el("div", "sets", []);
      (exercise.sets || []).forEach(function (set) {
        var type = set.type || "normal";
        var label = type === "warmup" ? "W" : type === "failure" ? "F" : type === "dropset" ? "D" : String(++counter);
        sets.append(el("span", "set-label " + type, [label]), el("span", "", [setText(set, unit)]));
      });
      var superset = exercise.superset_id != null;
      return el("li", "exercise" + (superset ? " superset" : ""), [
        el("div", "exercise-head", [
          el("span", "exercise-title", [exercise.title]),
          superset ? el("span", "tag", ["Superset " + letters[exercise.superset_id]]) : null,
          exercise.rest_seconds ? el("span", "muted small", ["Rest " + clock(exercise.rest_seconds)]) : null
        ]),
        exercise.notes ? el("div", "notes small", [exercise.notes]) : null,
        sets
      ]);
    }));
  }

  function setCount(routine) {
    return routine.exercises.reduce(function (sum, exercise) { return sum + (exercise.sets || []).length; }, 0);
  }

  function saveFooter(save, label, describe) {
    var button = el("button", "", [label]);
    var status = el("span", "status muted small", ["Not saved yet."]);
    button.addEventListener("click", function () {
      button.disabled = true;
      status.className = "status muted small";
      status.textContent = "Saving…";
      request("tools/call", { name: save.tool, arguments: save.arguments }).then(function (result) {
        var text = ((result && result.content) || []).map(function (part) { return part.text || ""; }).join("\\n");
        if (!result || result.isError) throw new Error(text || "Hevy didn't save it.");
        var data = {};
        try { data = JSON.parse(text); } catch (error) {}
        button.textContent = data.already_saved ? "Already in Hevy" : "Saved in Hevy";
        button.className = "done";
        status.textContent = "Open Hevy to see it.";
        request("ui/update-model-context", {
          content: [{ type: "text", text: "The user saved this " + describe + " in Hevy from the card (save_id " + save.arguments.save_id + "). Result: " + text }]
        }).catch(function () {});
      }).catch(function (error) {
        button.disabled = false;
        status.className = "status error small";
        status.textContent = error.message;
      });
    });
    return el("div", "footer", [button, status]);
  }

  // ---- views ----

  function routineView(data) {
    var routine = data.routine;
    return [
      el("div", "", [
        el("div", "eyebrow", ["Hevy · Routine preview" + (data.folder && data.folder.title ? " · " + data.folder.title : "")]),
        el("h1", "", [routine.title])
      ]),
      el("div", "stats", [
        el("span", "", [el("b", "", [routine.exercises.length]), " exercises"]),
        el("span", "", [el("b", "", [setCount(routine)]), " sets"])
      ]),
      routine.notes ? el("div", "notes", [routine.notes]) : null,
      exerciseList(routine.exercises, data.weight_unit),
      saveFooter(data.save, "Save in Hevy", "routine")
    ];
  }

  function planView(data) {
    var folder = data.folder || {};
    return [
      el("div", "", [
        el("div", "eyebrow", ["Hevy · Plan preview" + (folder.is_new ? " · new folder" : "")]),
        el("h1", "", [folder.title || "My Routines"])
      ]),
      el("div", "stats", [el("span", "", [el("b", "", [data.routines.length]), " routines"])]),
      el("div", "", data.routines.map(function (routine, index) {
        var box = el("details", "box", [
          el("summary", "", [
            el("h2", "", [routine.title]),
            el("span", "muted small", [routine.exercises.length + " exercises · " + setCount(routine) + " sets"])
          ]),
          routine.notes ? el("div", "notes", [routine.notes]) : null,
          exerciseList(routine.exercises, data.weight_unit)
        ]);
        box.style.marginBottom = "8px";
        if (index === 0) box.open = true;
        return box;
      })),
      saveFooter(data.save, "Save plan in Hevy", "plan")
    ];
  }

  function when(iso) {
    try {
      return new Date(iso).toLocaleString(context.locale, {
        weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: context.timeZone
      });
    } catch (error) { return iso; }
  }

  function workoutBox(workout, unit, open) {
    var seconds = (Date.parse(workout.end_time) - Date.parse(workout.start_time)) / 1000;
    var volume = 0, sets = 0;
    workout.exercises.forEach(function (exercise) {
      (exercise.sets || []).forEach(function (set) {
        sets++;
        if (set.weight_kg != null && set.reps != null) volume += set.weight_kg * set.reps;
      });
    });
    var box = el("details", "box", [
      el("summary", "", [
        el("div", "", [el("h2", "", [workout.title]), el("div", "muted small", [when(workout.start_time)])])
      ]),
      el("div", "stats", [
        seconds > 0 ? el("span", "", ["Duration ", el("b", "", [clock(seconds)])]) : null,
        volume > 0 ? el("span", "", ["Volume ", el("b", "", [Math.round(unit === "lb" ? volume * 2.20462 : volume).toLocaleString(context.locale) + " " + unit])]) : null,
        el("span", "", [el("b", "", [sets]), " sets"])
      ]),
      workout.description ? el("div", "notes", [workout.description]) : null,
      exerciseList(workout.exercises, unit)
    ]);
    box.open = open;
    return box;
  }

  function workoutsView(data) {
    var workouts = data.workouts || [];
    return [
      el("div", "", [
        el("div", "eyebrow", ["Hevy · Workouts"]),
        el("h1", "", [workouts.length === 1 ? workouts[0].title : workouts.length + " workouts"])
      ]),
      workouts.length === 0 ? el("p", "muted", ["No workouts."]) : null,
      el("div", "", workouts.map(function (workout, index) {
        var box = workoutBox(workout, data.weight_unit, index === 0);
        box.style.marginBottom = "8px";
        return box;
      }))
    ];
  }

  function render(result) {
    var data = result.structuredContent;
    root.replaceChildren();
    if (result.isError || !data) {
      var text = ((result.content || [])[0] || {}).text || "Nothing to show.";
      root.append(el("p", "status error", [text]));
      return;
    }
    var view = data.kind === "routine" ? routineView : data.kind === "plan" ? planView : workoutsView;
    view(data).forEach(function (node) { if (node) root.append(node); });
  }
})();
</script>
</body>
</html>
`
