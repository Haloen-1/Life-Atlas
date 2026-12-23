/* The small window delegates every write to its owner, never a stale copy of app state. */
(() => {
  const owner = window;
  let connected = true;
  let poppedWindow;
  const panels = new Set();
  owner.addEventListener("pagehide", () => {
    connected = false;
    panels.forEach(panel => panel.refresh());
  });
  const enabled = () => state.settings.quickCapture !== false;
  const api = {
    snapshot() {
      if (!connected || owner.closed) throw new Error("Life Atlas was closed or reloaded. Reopen Quick capture from the app to save; keep this draft here.");
      return {
        topics: state.topics.map(topic => ({ id: topic.id, title: topic.title, parentId: topic.parentId })),
        tasks: state.tasks.map(task => ({ id: task.id, topicId: task.topicId, text: task.text, done: task.done, order: task.order })),
        hoverShading: state.settings.hoverShading !== false, effects: state.settings.effects !== "off",
        phase: document.body.dataset.phase, strength: document.body.dataset.motionStyle,
        theme: document.body.dataset.theme || "sage", motion: state.settings.gentleMotion !== false
      };
    },
    write(action, topicId, text, taskId, done) {
      if (!connected || owner.closed) throw new Error("Life Atlas was closed or reloaded. Reopen Quick capture from the app to save; keep this draft here.");
      if (localStorage.getItem(STORAGE_KEY) !== lastSavedAtlasState)
        throw new Error("Another app window changed your data. Reload the main Life Atlas window before saving this draft.");
      const topic = state.topics.find(item => item.id === topicId);
      if (!topic) throw new Error("This area no longer exists. Choose another area.");
      const before = clone(state);
      try {
        if (action === "tasks") {
          state.tasks.push({ id: createId(), topicId, text, done: false,
            order: nextTaskOrder(topicId), subtasks: [], createdAt: Date.now() });
        } else if (action === "notes") {
          const notes = readAreaNote(topic.notes, topic.notesFormat);
          const paragraph = document.createElement("p");
          paragraph.textContent = text;
          notes.content.append(paragraph);
          topic.notes = notes.innerHTML;
          topic.notesFormat = "html";
        } else {
          const task = state.tasks.find(item => item.id === taskId && item.topicId === topicId);
          if (!task) throw new Error("That task no longer exists.");
          if (done && !task.done) recordActivity(task.text, topic.title);
          task.done = done;
        }
        saveState();
      } catch (error) { state = before; throw error; }
      // Avoid resetting a live rich-text selection for an unrelated quick task.
      if (document.activeElement !== els.topicNotes || action === "notes") render();
      panels.forEach(panel => panel.refresh());
    }
  };

  function makePanel(doc, isPopup) {
    const win = doc.defaultView;
    const panel = doc.createElement("aside");
    panel.className = "quick-capture";
    panel.id = "quickCapture";
    panel.hidden = !isPopup;
    panel.setAttribute("aria-label", "Quick capture");
    panel.innerHTML = `
      <header class="quick-heading"><img src="${new URL("icon.svg", location.href).href}" alt="" width="24" height="24"><strong>Quick capture</strong>
        <button type="button" class="quick-pop" aria-label="Open quick capture in a separate window" title="Open separate window">Pop out</button>
        <button type="button" class="quick-close" aria-label="Close quick capture" title="Close">&times;</button></header>
      <div class="quick-area-picker"><button type="button" class="quick-area-trigger" aria-expanded="false">Choose area</button>
        <div class="quick-area-menu" hidden><input type="search" aria-label="Find area" placeholder="Find area"><div class="quick-area-options"></div></div></div>
      <div class="quick-tabs" role="group" aria-label="Capture type"><button type="button" data-mode="tasks" aria-pressed="true">Checklist</button><button type="button" data-mode="notes" aria-pressed="false">Note</button></div>
      <form class="quick-form"><label class="sr-only" for="quickText">Small next step or note</label><textarea id="quickText" rows="2" placeholder="One small next step" required></textarea><button class="primary-button compact" type="submit">Add task</button></form>
      <div class="quick-tasks" aria-label="Area checklist"></div><p class="quick-status" role="status"></p>`;
    const get = selector => panel.querySelector(selector);
    let area = state.selectedTopicId, mode = "tasks", signature = "", topics = [];
    const menu = get(".quick-area-menu"), trigger = get(".quick-area-trigger");
    const input = get("textarea"), status = get(".quick-status"), taskList = get(".quick-tasks");
    const drafts = new Map();
    const path = topic => {
      const names = [topic.title], seen = new Set([topic.id]);
      let parent = topics.find(item => item.id === topic.parentId);
      while (parent && parent.id !== "root" && !seen.has(parent.id)) {
        seen.add(parent.id); names.unshift(parent.title); parent = topics.find(item => item.id === parent.parentId);
      }
      return names.join(" / ");
    };
    const saveDraft = () => drafts.set(area + ":" + mode, input.value);
    const setContext = (id, nextMode = mode) => {
      saveDraft();
      area = id; mode = nextMode;
      input.value = drafts.get(area + ":" + mode) || "";
      panel.querySelectorAll("[data-mode]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
      input.placeholder = mode === "notes" ? "A thought worth keeping" : "One small next step";
      input.rows = mode === "notes" ? 5 : 2;
      get("[type=submit]").textContent = mode === "notes" ? "Save note" : "Add task";
      taskList.hidden = mode === "notes";
      signature = ""; refresh(); status.textContent = ""; input.focus();
    };
    const listAreas = () => {
      const query = get("[type=search]").value.toLowerCase();
      const list = get(".quick-area-options"); list.replaceChildren();
      topics.filter(topic => path(topic).toLowerCase().includes(query)).forEach(topic => {
        const button = doc.createElement("button");
        button.type = "button"; button.textContent = path(topic);
        button.setAttribute("aria-pressed", String(topic.id === area));
        button.onclick = () => { menu.hidden = true; trigger.setAttribute("aria-expanded", "false"); setContext(topic.id); };
        list.append(button);
      });
    };
    function refresh() {
      if (win.closed) return;
      try {
        const snapshot = api.snapshot();
        doc.body.classList.toggle("hover-shading", snapshot.hoverShading);
        doc.body.dataset.theme = snapshot.theme;
        doc.body.dataset.phase = snapshot.phase;
        doc.body.dataset.motionStyle = snapshot.strength;
        doc.body.classList.toggle("reduced-motion", !snapshot.motion);
        topics = snapshot.topics;
        const topic = topics.find(item => item.id === area);
        trigger.textContent = topic ? path(topic) : "Choose an area";
        if (!menu.hidden) listAreas();
        const tasks = snapshot.tasks.filter(task => task.topicId === area && !task.done).sort((a,b) => (a.order || 0) - (b.order || 0));
        const next = JSON.stringify([area, tasks]);
        if (next === signature) return;
        signature = next; taskList.replaceChildren();
        if (!tasks.length) {
          const empty = doc.createElement("p"); empty.className = "quick-empty"; empty.textContent = "A little room to begin."; taskList.append(empty);
        }
        tasks.forEach(task => {
          const row = doc.createElement("label"); row.className = "quick-task"; row.dataset.taskId = task.id;
          const check = doc.createElement("input"); check.type = "checkbox"; check.setAttribute("aria-label", "Complete " + task.text);
          const name = doc.createElement("span"); name.textContent = task.text;
          check.onchange = () => {
            try {
              const ghost = row.cloneNode(true);
              ghost.querySelector("input").disabled = true;
              api.write("complete", area, "", task.id, true);
              if (snapshot.motion && snapshot.effects && !win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                taskList.prepend(ghost);
                ghost.animate([{opacity:0.7,transform:"translateX(0)"},{opacity:0,transform:"translateX(8px)"}],
                  {duration:220,easing:"ease-out"}).finished.then(() => ghost.remove()).catch(() => ghost.remove());
              }
              status.textContent = "Completed";
              const undo = doc.createElement("button"); undo.type = "button"; undo.textContent = "Undo";
              undo.onclick = () => { try { api.write("complete", area, "", task.id, false); status.textContent = "Completion undone"; } catch(error) { status.textContent = error.message; } };
              status.append(" ", undo);
            } catch (error) { check.checked = false; status.textContent = error.message; }
          };
          row.append(check, name); taskList.append(row);
        });
      } catch (error) { status.textContent = error.message; get("[type=submit]").disabled = true; taskList.querySelectorAll("input").forEach(el => { el.disabled = true; }); }
    }
    get("form").onsubmit = event => {
      event.preventDefault();
      const text = input.value.trim(); if (!text) return;
      try {
        api.write(mode, area, text);
        input.value = ""; saveDraft(); status.textContent = mode === "notes" ? "Saved to area notes" : "Task added"; input.focus();
      } catch (error) { status.textContent = error.message; }
    };
    input.onkeydown = event => {
      if (event.key === "Enter" && !event.shiftKey && (mode === "tasks" || event.ctrlKey || event.metaKey)) {
        event.preventDefault(); get("form").requestSubmit();
      }
    };
    panel.querySelectorAll("[data-mode]").forEach(button => { button.onclick = () => setContext(area, button.dataset.mode); });
    trigger.onclick = () => {
      menu.hidden = !menu.hidden; trigger.setAttribute("aria-expanded", String(!menu.hidden));
      if (!menu.hidden) { listAreas(); get("[type=search]").focus(); }
    };
    get("[type=search]").oninput = listAreas;
    panel.onkeydown = event => { if (event.key === "Escape") { menu.hidden = true; trigger.setAttribute("aria-expanded", "false"); trigger.focus(); } };
    doc.addEventListener("pointerdown", event => { if (!get(".quick-area-picker").contains(event.target)) { menu.hidden = true; trigger.setAttribute("aria-expanded", "false"); } });
    get(".quick-close").onclick = () => { if (isPopup) win.close(); else { panel.hidden = true; launcher.focus(); } };
    get(".quick-pop").hidden = isPopup;
    get(".quick-pop").onclick = () => popOut(area, mode, input, panel);
    doc.body.append(panel);
    const controller = { refresh, open(id, kind) { panel.hidden = false; setContext(id, kind); }, panel, input };
    panels.add(controller);
    const timer = win.setInterval(() => { if (!panel.hidden) refresh(); }, 800);
    win.addEventListener("pagehide", () => { win.clearInterval(timer); panels.delete(controller); });
    if (isPopup) win.addEventListener("beforeunload", event => {
      saveDraft();
      if ([...drafts.values()].some(value => value.trim())) { event.preventDefault(); event.returnValue = ""; }
    });
    refresh();
    return controller;
  }
  function popOut(area, mode, draftInput, sourcePanel) {
    if (poppedWindow && !poppedWindow.closed) { poppedWindow.focus(); return; }
    const popup = window.open("about:blank", "_blank", "popup,width=390,height=560");
    if (!popup) { sourcePanel.querySelector(".quick-status").textContent = "Allow popups for Life Atlas to open the separate window."; return; }
    poppedWindow = popup;
    popup.document.title = "Life Atlas - Quick capture";
    const meta = popup.document.createElement("meta"); meta.name = "viewport"; meta.content = "width=device-width, initial-scale=1";
    const sheet = popup.document.createElement("link"); sheet.rel = "stylesheet"; sheet.href = new URL("styles.css", location.href).href;
    const polish = sheet.cloneNode();
    polish.href = new URL("atlas-ui.css", location.href).href;
    popup.document.head.append(meta, sheet, polish);
    popup.document.body.className = "quick-window";
    const control = makePanel(popup.document, true);
    control.open(area, mode); control.input.value = draftInput.value; draftInput.value = "";
    sourcePanel.hidden = true;
  }

  const launcher = document.createElement("button");
  launcher.id = "quickCaptureLauncher"; launcher.className = "quick-launcher"; launcher.type = "button";
  launcher.textContent = "+ Capture"; launcher.setAttribute("aria-label", "Open quick capture");
  document.body.append(launcher);
  const main = makePanel(document, false);
  window.openAreaQuickCapture = (id, mode = "tasks") => main.open(id, mode);
  launcher.onclick = () => main.open(state.selectedTopicId, "tasks");
  document.getElementById("workspaceQuickCapture").onclick = () => { toggleStudioDrawer(false); main.open(state.selectedTopicId, "tasks"); };
  const toggle = document.getElementById("workspaceQuickEnabled");
  const sync = () => {
    toggle.checked = enabled(); launcher.hidden = !enabled();
    document.body.classList.toggle("hide-quick-capture", !enabled());
    if (!enabled()) main.panel.hidden = true;
  };
  toggle.onchange = () => { state.settings.quickCapture = toggle.checked; saveState(); sync(); };
  sync();

  // Pointer reordering avoids the browser's native drag ghost and drop cursor.
  let suppressClick = false;
  els.subjectTabs.addEventListener("click", event => {
    if (suppressClick) { event.stopImmediatePropagation(); event.preventDefault(); suppressClick = false; }
  }, true);
  const reorder = (button, target) => {
    const order = [...state.settings.areaTabOrder], from = order.indexOf(button.dataset.view), to = order.indexOf(target.dataset.view);
    if (from < 0 || to < 0 || from === to) return;
    const boxes = new Map([...els.subjectTabs.children].map(el => [el, el.getBoundingClientRect()]));
    els.subjectTabs.querySelectorAll("button").forEach(el => el.getAnimations().forEach(animation => animation.cancel()));
    order.splice(to, 0, order.splice(from, 1)[0]); state.settings.areaTabOrder = order;
    saveState(); applyAppSettings();
    if (state.settings.gentleMotion !== false && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      boxes.forEach((box, el) => { const dx = box.left - el.getBoundingClientRect().left; if (dx) el.animate([{transform: `translateX(${dx}px)`},{transform: "translateX(0)"}], {duration:160,easing:"ease-out"}); });
    button.focus();
  };
  els.subjectTabs.querySelectorAll("[data-view]").forEach(button => {
    button.title = "Drag to reorder for all areas; Alt + Left or Right also moves this tab";
    button.onkeydown = event => {
      if (!event.altKey || !["ArrowLeft","ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...els.subjectTabs.children], next = buttons[buttons.indexOf(button) + (event.key === "ArrowLeft" ? -1 : 1)];
      if (next) reorder(button, next);
    };
    button.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      suppressClick = false;
      const start = event.clientX, pointer = event.pointerId;
      let dragged = false;
      const host = els.subjectTabs;
      [...host.children].forEach(el => el.getAnimations().forEach(animation => animation.cancel()));
      const slots = [...host.children].map(el => { const rect = el.getBoundingClientRect(); return rect.left + rect.width / 2; });
      host.setPointerCapture(pointer);
      host.onpointermove = move => {
        if (move.pointerId !== pointer || Math.abs(move.clientX - start) < 7 && !dragged) return;
        dragged = true; button.classList.add("tab-moving");
        // Use stationary slots, not animated hit boxes that move beneath the pointer.
        const index = slots.reduce((best, center, i) => Math.abs(center - move.clientX) < Math.abs(slots[best] - move.clientX) ? i : best, 0);
        const target = host.children[index];
        if (target && target !== button) reorder(button, target);
      };
      const finish = end => {
        suppressClick = dragged; button.classList.remove("tab-moving");
        host.onpointermove = host.onpointerup = host.onpointercancel = host.onlostpointercapture = null;
        if (host.hasPointerCapture(pointer)) host.releasePointerCapture(pointer);
        if (!dragged && end.type === "pointerup") { currentTopic().view = button.dataset.view; saveState(); render(); }
        setTimeout(() => { suppressClick = false; }, 0);
      };
      host.onpointerup = host.onpointercancel = host.onlostpointercapture = finish;
    };
  });
})();
