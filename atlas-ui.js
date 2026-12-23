// Shared interaction preferences live alongside the existing Workspace settings.
const atlasSettings = {
  appearanceSettings: [
    ["density", "Spacing", {comfortable:"Comfortable", compact:"Compact", spacious:"Spacious"}],
    ["adaptive", "Adapt colors to time of day", false],
    ["motionStyle", "Motion strength", {natural:"Natural", subtle:"Subtle"}],
    ["transitionStyle", "Page transitions", {auto:"Automatic", fade:"Fade", slide:"Slide"}],
    ["effects", "Completion effects", {minimal:"Minimal", celebrate:"Milestones", off:"Off"}]
  ],
  readingSettings: [
    ["journalLook", "Journal paper", {quiet:"Soft sage", match:"Follow app", evening:"Warm", adaptive:"Time of day"}],
    ["growJournal", "Expand as I write", true],
    ["libraryTools", "Journal search and timeline", true],
    ["journalGestures", "Swipe days and pinch to zoom", true]
  ],
  navigationSettings: [
    ["startup", "Start on", {last:"Last page", life:"Life", today:"Today"}],
    ["sidebarMode", "Sidebar", {full:"Full", rail:"Compact", auto:"Automatic"}],
    ["pins", "Pinned areas", true],
    ["searchShortcut", "Search with ⌘K or Ctrl+K", true],
    ["searchJournal", "Include journal in global search", false],
    ["navGestures", "Swipe back and forward", true],
    ["rememberScroll", "Remember scroll positions", true],
    ["keepDrafts", "Remember unfinished tasks", true],
    ["inlineTasks", "Edit task text in place", true],
    ["undoActions", "Show Undo after changes", true]
  ],
  planningSettings: [
    ["calendarLayout", "Small-screen calendar", {grid:"Month grid", list:"Day list"}],
    ["timeWheels", "Time wheels for plans and reminders", true],
    ["nowLine", "Show the current time", true],
    ["followTime", "Scroll to now when opening today", false]
  ]
};

const ui = id => document.getElementById(id);
const scrollMemory = new Map();
const forwardViews = [];
let goingBack = false;
let lastPage = "";
let currentDay = "";
const motionAllowed = () => state.settings.gentleMotion !== false && !matchMedia("(prefers-reduced-motion: reduce)").matches;

function setupPreferences() {
  for (const [group, rows] of Object.entries(atlasSettings)) {
    for (const [key, label, options] of rows) {
      const row = document.createElement("label");
      row.className = "studio-setting-row";
      const name = document.createElement("strong");
      name.textContent = label;
      const toggle = typeof options === "boolean";
      const input = document.createElement(toggle ? "input" : "select");
      input.id = key;
      input.setAttribute("aria-label", label);
      if (toggle) input.type = "checkbox";
      else for (const [value, title] of Object.entries(options)) input.add(new Option(title, value));
      row.append(name, input);
      ui(group).append(row);
      input.addEventListener("change", () => {
        state.settings[key] = toggle ? input.checked : input.value;
        if (key === "rememberScroll" && !input.checked) scrollMemory.clear();
        if (key === "keepDrafts" && !input.checked) delete state.taskDrafts;
        if (key === "keepDrafts" && input.checked) rememberTaskDraft();
        if (key === "libraryTools" && !input.checked) ui("librarySearch").value = "";
        saveState();
        render();
      });
    }
  }
  ui("planningSettings").append(ui("exam24Hour").closest("label"));
  for (const id of ["appThemeSelect", "motionToggle", "hoverShadingToggle"]) {
    ui("appearanceSettings").prepend(ui(id).closest("label"));
  }
}

function updateAppearance() {
  const s = state.settings;
  const hour = new Date().getHours();
  const phase = hour < 6 || hour >= 22 ? "night" : hour < 11 ? "morning" : hour < 17 ? "day" : "evening";
  document.body.dataset.phase = s.adaptive ? phase : "manual";
  document.body.dataset.theme = s.adaptive ? (phase === "night" ? "night" : "sage") : s.theme || "sage";
  document.body.dataset.paper = s.journalLook === "adaptive" ? phase : s.journalLook || "quiet";
}

function applyPreferences() {
  const s = state.settings;
  for (const rows of Object.values(atlasSettings)) {
    for (const [key, , options] of rows) {
      if (typeof options === "boolean") ui(key).checked = s[key] ?? options;
      else ui(key).value = Object.hasOwn(options, s[key]) ? s[key] : Object.keys(options)[0];
    }
  }
  for (const key of ["density", "motionStyle", "sidebarMode", "effects", "calendarLayout"]) document.body.dataset[key] = ui(key).value;
  updateAppearance();
  document.body.classList.toggle("use-time-wheels", s.timeWheels !== false);
  ui("findAtlas").querySelector("kbd").hidden = s.searchShortcut === false;
  ui("appThemeSelect").disabled = Boolean(s.adaptive);
  ui("motionStyle").disabled = ui("transitionStyle").disabled = !s.gentleMotion;
  ui("journalBody").classList.toggle("expand-writing", s.growJournal !== false);
  sizeJournalPage();
  ui("librarySearch").closest(".library-controls").hidden = s.libraryTools === false;
  ui("workspaceToday").hidden = s.visibleSections.today === false;
  ui("startup").querySelector('[value="today"]').disabled = s.visibleSections.today === false;
  ui("pinArea").hidden = s.pins === false || state.appView !== "life" || state.selectedTopicId === "root";
  const pinned = currentTopic().pinned === true;
  ui("pinArea").textContent = pinned ? "Unpin" : "Pin";
  ui("pinArea").setAttribute("aria-pressed", String(pinned));
  const list = ui("pinnedAreas");
  list.replaceChildren();
  for (const area of state.topics.filter(area => area.pinned && area.id !== "root")) {
    const button = document.createElement("button");
    button.textContent = area.title;
    button.title = area.title;
    button.onclick = () => selectTopic(area.id);
    list.append(button);
  }
  list.hidden = !list.childElementCount || s.pins === false;
}

function rememberTaskDraft() {
  if (state.settings.keepDrafts === false) return;
  const id = state.selectedTopicId;
  state.taskDrafts ||= {};
  if (els.taskInput.value) state.taskDrafts[id] = els.taskInput.value;
  else delete state.taskDrafts[id];
}

function updatePagePosition(page) {
  if (page === lastPage) return;
  if (lastPage && state.settings.rememberScroll !== false) scrollMemory.set(lastPage, scrollY);
  lastPage = page;
}

function restorePagePosition() {
  const top = scrollMemory.get(lastPage) || 0;
  window.scrollTo({top, behavior:"instant"});
  if (state.appView === "time" && !ui("weeklyView").hidden && !top) scrollToCurrentTime();
}

function navigationSnapshot() {
  return {
    appView: state.appView,
    selectedTopicId: state.selectedTopicId,
    view: currentTopic().view,
    schedule: document.querySelector("[data-schedule-view].active")?.dataset.scheduleView
  };
}

function restoreNavigation(page) {
  if (state.settings.visibleSections[state.appView] === false) state.appView = "life";
  if (state.appView === "life") currentTopic().view = page?.view || "topics";
  if (state.appView === "time" && ["week", "library", "journal"].includes(page?.schedule)) {
    selectScheduleView(page.schedule);
  }
  saveState();
  render();
}

function showForwardView() {
  const next = forwardViews.pop();
  if (!next) return;
  pushHistory(true);
  state.appView = next.appView;
  state.selectedTopicId = state.topics.some(t => t.id === next.selectedTopicId) ? next.selectedTopicId : "root";
  restoreNavigation(next);
}

function updateCurrentTime() {
  const lane = els.idealTimeLane;
  let line = ui("currentTimeLine");
  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  const start = Number(lane.dataset.windowStart), end = Number(lane.dataset.windowEnd);
  if ((state.settings.nowLine === false && !state.settings.followTime) || now.getDay() !== state.timeScheduleDay || minute < start || minute >= end) {
    line?.remove();
    return;
  }
  if (!line) {
    line = document.createElement("div");
    line.id = "currentTimeLine";
    lane.append(line);
  }
  line.style.visibility = state.settings.nowLine === false ? "hidden" : "";
  const label = document.createElement("span");
  label.textContent = formatMinute(minute);
  line.replaceChildren(label);
  line.style.top = ((minute - start) / (end - start) * 100) + "%";
}

function scrollToCurrentTime() {
  if (state.settings.followTime && state.appView === "time" && !ui("weeklyView").hidden) {
    ui("currentTimeLine")?.scrollIntoView({block:"center", behavior: motionAllowed() ? "smooth" : "instant"});
  }
}

function renderToday() {
  const host = ui("todayView");
  host.hidden = state.appView !== "today";
  if (host.hidden) return;
  const today = todayKey(), now = new Date();
  currentDay = today;
  host.replaceChildren();
  const visible = state.settings.visibleSections;
  const date = document.createElement("p");
  date.className = "today-date";
  date.textContent = now.toLocaleDateString(undefined, {weekday:"long",month:"long",day:"numeric"});
  host.append(date);
  function section(title, empty, rows) {
    const group = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = title;
    group.append(heading);
    if (!rows.length) {
      const text = document.createElement("p");
      text.textContent = empty;
      group.append(text);
    }
    for (const [title, context, action] of rows) {
      const button = document.createElement("button");
      const name = document.createElement("span");
      const detail = document.createElement("small");
      name.textContent = title;
      detail.textContent = context;
      button.append(name,detail);
      button.onclick = action;
      group.append(button);
    }
    host.append(group);
  }
  const agenda = [];
  if (visible.time) {
    for (const block of state.timeBlocks) {
      if (block.kind !== "ideal" || block.season !== state.timeScheduleSeason || !blockRepeatsOn(block, now.getDay())) continue;
      agenda.push([block.start, block.name, () => {
        state.timeScheduleDay = now.getDay();
        openAppView("time");
        selectScheduleView("week");
        const item = [...els.idealTimeLane.querySelectorAll(".time-block")].find(el => el.dataset.timeBlockId === block.id);
        item?.scrollIntoView({block:"center"});
      }]);
    }
  }
  if (visible.calendar) for (const plan of state.studyPlans.filter(plan => eventCoversDate(plan, today))) {
    agenda.push([eventStartTime(plan), plan.name, () => openCalendarDay(today)]);
  }
  if (visible.time || visible.calendar) section("On today’s schedule", "No plans today", agenda
    .sort(([a],[b]) => (a || "").localeCompare(b || ""))
    .map(([time,name,action]) => [name, time ? formatTime(time) : "All day", action]));
  if (visible.exams) section("Upcoming tests", "No upcoming tests", state.exams.filter(e => new Date(e.when) >= now)
    .sort((a,b) => new Date(a.when) - new Date(b.when)).slice(0,5).map(e => [e.name,formatDateTime(e.when),() => openExamResult(e)]));
  section("Open tasks", "All caught up", state.tasks.filter(t => !t.done).sort((a,b) => b.order-a.order)
    .map(t => [t.text, topicTitle(t.topicId), () => openTaskResult(t)]));
  if (visible.habits) section("Habits due", "No habits due right now", state.habits.filter(h => habitIsVisible(h,today))
    .map(h => [h.name, "Check in", () => toggleHabit(h.id,today)]));
}

function openExamResult(exam) {
  openAppView("exams");
  const card = [...els.examList.children].find(item => item.dataset.examId === exam.id);
  card?.scrollIntoView({block:"center"});
  card?.querySelector("button")?.focus({preventScroll:true});
}

function openCalendarDay(date) {
  const day = new Date(date + "T12:00");
  state.calendarMonth = day.getMonth();
  state.calendarYear = day.getFullYear();
  openAppView("calendar");
  if (!state.calendarPlannerOpen || state.selectedCalendarDate !== date) selectCalendarDate(date);
  els.dayPlanner.scrollIntoView({block:"nearest"});
}

function openAreaTab(id, view) {
  if (!state.topics.some(t => t.id === id)) return;
  if (state.appView !== "life" || state.selectedTopicId !== id || currentTopic().view !== view) pushHistory();
  state.appView = "life";
  state.selectedTopicId = id;
  currentTopic().view = view;
  saveState();
  render();
}

function openTaskResult(task) {
  state.taskFilter = task.done ? "done" : "open";
  state.taskSearch = "";
  expandedTaskId = task.id;
  openAreaTab(task.topicId, "homework");
  const row = [...els.taskList.children].find(row => row.dataset.taskId === task.id);
  row?.scrollIntoView({block:"center"});
  row?.querySelector(".task-body").focus({preventScroll:true});
}

function openJournalDate(date) {
  openAppView("time");
  selectScheduleView("journal");
  ui("journalDate").value = date;
  renderJournalEntry();
  ui("journalBody").focus({preventScroll:true});
  ui("journalView").scrollIntoView({block:"start"});
}

function searchAtlas() {
  const query = ui("atlasQuery").value.toLowerCase().trim();
  const results = ui("atlasResults");
  results.replaceChildren();
  results.scrollTop = 0;
  const visible = state.settings.visibleSections;
  function add(name, kind, action, keywords = "") {
    if (results.childElementCount >= 60 || ![name, kind, keywords].join(" ").toLowerCase().includes(query)) return;
    const option = document.createElement("button");
    option.type = "button";
    const title = document.createElement("span");
    const type = document.createElement("small");
    title.textContent = name;
    type.textContent = kind;
    option.append(title,type);
    option.onclick = () => { ui("atlasFinder").close(); action(); };
    results.append(option);
  }
  for (const button of els.appNav.querySelectorAll("button:not([hidden])")) {
    add(button.textContent.trim(), "Section", () => button.click());
  }
  if (visible.time) {
    add("Journal", "Write today", () => openJournalDate(todayKey()));
    add("Journal library", "Browse", () => { openAppView("time"); selectScheduleView("library"); });
  }
  for (const t of state.topics) {
    add(t.title, t.pinned && state.settings.pins !== false ? "Pinned area" : "Area", () => selectTopic(t.id));
    if (query && t.notes) add(t.title, "Notes", () => openAreaTab(t.id,"notes"),areaNoteText(t));
  }
  if (query) {
    for (const t of state.tasks) add(t.text,topicTitle(t.topicId) + " · Task",() => openTaskResult(t));
    if (visible.brain) for (const n of state.brainNotes) add(n.title,"Blabber",() => { openAppView("brain"); selectBrainNote(n.id); }, n.body);
    if (visible.habits) for (const h of state.habits) add(h.name,"Habit",() => { openAppView("habits"); openHabitEditor(h.id); });
    if (visible.exams) for (const e of state.exams) add(e.name,"Test",() => openExamResult(e));
    if (visible.calendar) for (const event of state.studyPlans) add(event.name,"Event",() => openCalendarDay(event.start || todayKey()));
    if (visible.time) for (const block of state.timeBlocks.filter(b => b.kind === "ideal")) add(block.name,"Schedule",() => {
      state.timeScheduleSeason = block.season;
      state.timeScheduleDay = daysForTimeBlock(block)[0];
      openAppView("time"); selectScheduleView("week"); renderTimeTracker(); openTimeBlockEditor(block.id);
    });
    if (visible.finance) for (const item of state.financeTransactions) add(item.name,"Money",() => {
      openAppView("finance");
      [...els.financeList.children].find(row => row.dataset.transactionId === item.id)?.scrollIntoView({block:"center"});
    }, item.source);
    if (visible.time && state.settings.searchJournal) {
      for (const [date, entry] of Object.entries(state.journalEntries || {})) {
        if (entry?.body) add(date, "Journal", () => openJournalDate(date), entry.body);
      }
    }
  }
  if (!results.childElementCount) results.textContent = "No matches";
}

function openFinder() {
  toggleStudioDrawer(false);
  closeAtlasSelect();
  ui("dataMenu").hidePopover();
  ui("atlasQuery").value = "";
  ui("atlasFinder").showModal();
  searchAtlas();
  ui("atlasQuery").focus();
}

function setupNavigation() {
  setupSectionIcons();
  ui("dataMenu").addEventListener("beforetoggle", event => {
    if (event.newState !== "open") return;
    const box = ui("moreActions").getBoundingClientRect();
    ui("dataMenu").style.top = Math.max(8, Math.min(innerHeight - 158, box.bottom + 6)) + "px";
    ui("dataMenu").style.right = Math.max(8, innerWidth - box.right) + "px";
  });
  ui("dataMenu").onclick = () => ui("dataMenu").hidePopover();
  for (const id of ["findAtlas","mobileFind","workspaceFind"]) ui(id).onclick = openFinder;
  ui("workspaceToday").onclick = () => { toggleStudioDrawer(false); openAppView("today"); };
  ui("pinArea").onclick = () => {
    currentTopic().pinned = !currentTopic().pinned;
    saveState();
    applyPreferences();
  };
  ui("atlasQuery").oninput = searchAtlas;
  ui("atlasFinder").onkeydown = event => {
    const buttons = [...ui("atlasResults").children];
    if (event.key === "Enter" && event.target === ui("atlasQuery")) {
      event.preventDefault();
      buttons[0]?.click();
    }
    if (["ArrowDown","ArrowUp"].includes(event.key)) {
      event.preventDefault();
      const index = buttons.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
      (buttons[index] || ui("atlasQuery")).focus();
    }
  };
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
    if (state.settings.searchShortcut === false || journalFocusMode || event.target.isContentEditable ||
        document.querySelector("dialog[open], .modal-backdrop:not([hidden])")) return;
    event.preventDefault();
    openFinder();
  });
  els.taskInput.addEventListener("input", () => {
    if (state.settings.keepDrafts === false) return;
    rememberTaskDraft();
    saveState();
  });
  addEventListener("focus", refreshClock);
  let scrolling = false;
  addEventListener("scroll", () => {
    if (scrolling || state.appView !== "time" || ui("journalLibrary").hidden || ui("libraryTimeline").hidden) return;
    scrolling = true;
    requestAnimationFrame(() => {
      scrolling = false;
      updateLibraryPeriod();
    });
  }, {passive:true});
  setInterval(refreshClock, 60000);
}

function refreshClock() {
  updateAppearance();
  if (state.appView === "time") updateCurrentTime();
  if (state.appView === "today" && (currentDay !== todayKey() || !ui("todayView").contains(document.activeElement))) renderToday();
}

function enableTaskEdit(item, task) {
  if (state.settings.inlineTasks === false) return;
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "edit-task";
  edit.textContent = "Edit";
  edit.setAttribute("aria-label","Edit task");
  const body = item.querySelector(".task-body");
  item.querySelector(".task-text").append(edit);
  edit.onclick = () => {
    item.draggable = false;
    const input = document.createElement("input");
    input.className = "task-inline-edit";
    input.setAttribute("aria-label","Task text");
    input.value = task.text;
    body.replaceWith(input);
    input.focus();
    input.select();
    const finish = commit => {
      if (!input.isConnected) return;
      input.onblur = null;
      if (commit && input.value.trim() && input.value.trim() !== task.text) {
        const original = task.text;
        task.text = input.value.trim();
        saveState();
        offerUndo("Task edited", () => { task.text = original; });
      }
      input.replaceWith(body);
      item.draggable = true;
      const label = body.querySelector(".task-text");
      for (const child of label.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) child.textContent = displayTaskText(task, state.selectedTopicId);
      }
    };
    input.onblur = () => finish(true);
    input.onkeydown = event => {
      event.stopPropagation();
      if (event.key === "Escape" || event.key === "Enter") {
        event.preventDefault();
        finish(event.key === "Enter");
        edit.focus();
      }
    };
  };
}

function offerUndo(message, undo) {
  if (state.settings.undoActions === false) return;
  const owner = state;
  showToast(message);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Undo";
  button.onclick = () => {
    if (owner !== state) return;
    undo();
    saveState();
    render();
    showToast("Undone");
  };
  els.toast.append(button);
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    button.remove();
    els.toast.classList.remove("show");
  }, 6500);
}

function animateRows(list, update, key = "taskId") {
  if (!motionAllowed()) return update();
  const previous = new Map([...list.children].map(item => [item.dataset[key], item.getBoundingClientRect()]));
  update();
  const duration = state.settings.motionStyle === "subtle" ? 110 : 180;
  for (const item of list.children) {
    const rect = item.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) continue;
    const old = previous.get(item.dataset[key]);
    const offset = old ? old.top - rect.top : -5;
    if (Math.abs(offset) >= innerHeight || (old && !offset && old.height === rect.height)) continue;
    item.animate([
      {translate:"0 " + offset + "px", opacity:old ? 1 : .2, clipPath:old && old.height < rect.height ? "inset(0 0 " + (rect.height-old.height) + "px)" : "inset(0)"},
      {translate:"0 0", opacity:1, clipPath:"inset(0)"}
    ], {duration, easing:"ease-out"});
  }
}

let updateLibraryPeriod = () => {};
function syncLibraryTimeline() {
  const labels = [...ui("libraryEntries").querySelectorAll("h4")];
  const slider = ui("libraryScrub");
  ui("libraryTimeline").hidden = labels.length < 2;
  slider.max = Math.max(0, labels.length - 1);
  slider.value = 0;
  const show = index => {
    ui("libraryPeriod").textContent = labels[index]?.textContent || "";
    slider.setAttribute("aria-valuetext", ui("libraryPeriod").textContent);
  };
  const grids = labels.map(label => label.nextElementSibling);
  updateLibraryPeriod = () => {
    if (!grids.length || ui("journalLibrary").hidden) return;
    let start = 0, end = grids.length;
    while (start + 1 < end) {
      const mid = Math.floor((start + end) / 2);
      if (grids[mid].getBoundingClientRect().top <= 118) start = mid;
      else end = mid;
    }
    if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) start = grids.length - 1;
    slider.value = start;
    show(start);
  };
  show(0);
  slider.oninput = () => {
    show(slider.valueAsNumber);
    grids[slider.valueAsNumber]?.scrollIntoView({block:"start"});
  };
  requestAnimationFrame(updateLibraryPeriod);
}

function zoomLibrary(direction, anchor) {
  const scales = ["years", "months", "days"];
  const next = scales[scales.indexOf(state.settings.journalLibraryZoom) + direction];
  if (!next) return;
  setLibraryZoom(next, anchor);
}

function libraryZoomAnchor(anchor) {
  const tiles = [...ui("libraryEntries").querySelectorAll("[data-period]")];
  const visible = tile => tile.getBoundingClientRect().top >= 95 && tile.getBoundingClientRect().top < innerHeight;
  const selected = ui("journalDate")?.value;
  const target = anchor?.closest("[data-period]") || tiles.find(tile => selected?.startsWith(tile.dataset.period) && visible(tile)) || tiles.find(visible);
  return target && {period:target.dataset.period, top:target.getBoundingClientRect().top};
}

function restoreLibraryZoom({period, top}) {
  const tile = [...ui("libraryEntries").querySelectorAll("[data-period]")].find(item =>
    item.dataset.period.startsWith(period) || period.startsWith(item.dataset.period));
  if (tile) {
    window.scrollBy(0, tile.getBoundingClientRect().top - top);
    if (!ui("studioDrawer").classList.contains("is-open")) tile.focus({preventScroll:true});
  }
}

function setupGestures() {
  let distance = 0, lastWheel = 0, handled = false, wasZoom = false;
  const swipe = direction => {
    if (state.appView === "time" && !ui("journalView").hidden) {
      if (!journalFocusMode && state.settings.journalGestures !== false) ui(direction > 0 ? "journalNextDay" : "journalPreviousDay").click();
    } else if (state.settings.navGestures !== false && !journalFocusMode) {
      if (direction > 0) showForwardView();
      else if (canGoBack()) goBack();
    }
  };
  const surface = document.querySelector(".workspace");
  const ignore = target => target.closest("input, textarea, [contenteditable], .time-lane, .map-viewport, .time-wheel, .subject-tabs, .calendar-month-strip, dialog, [popover]");
  surface.addEventListener("wheel", event => {
    const zoom = event.ctrlKey && event.target.closest("#journalLibrary") && state.settings.journalGestures !== false;
    if (!zoom && (event.ctrlKey || ignore(event.target) || Math.abs(event.deltaX) < 2 * Math.abs(event.deltaY))) return;
    if (zoom) event.preventDefault();
    if (event.timeStamp - lastWheel > 220 || zoom !== wasZoom) { distance = 0; handled = false; }
    wasZoom = zoom;
    lastWheel = event.timeStamp;
    if (handled) return;
    distance += zoom ? -event.deltaY : event.deltaX;
    if (Math.abs(distance) < (zoom ? 10 : 80)) return;
    handled = true;
    if (zoom) zoomLibrary(Math.sign(distance),event.target);
    else swipe(Math.sign(distance));
  }, {passive:false});
  let start, pinch;
  const gap = touches => Math.hypot(touches[1].clientX - touches[0].clientX,touches[1].clientY - touches[0].clientY);
  surface.addEventListener("touchstart", event => {
    start = !ignore(event.target) && event.touches.length === 1 ? event.touches[0] : null;
    pinch = event.touches.length === 2 && event.target.closest("#journalLibrary") && state.settings.journalGestures !== false ? gap(event.touches) : 0;
  }, {passive:true});
  surface.addEventListener("touchmove", event => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    const delta = gap(event.touches) - pinch;
    if (Math.abs(delta) > 32) { pinch = 0; zoomLibrary(Math.sign(delta), event.target); }
  }, {passive:false});
  surface.addEventListener("touchend", event => {
    if (!start) return;
    const end = event.changedTouches[0], dx = start.clientX - end.clientX;
    if (Math.abs(dx) > 72 && Math.abs(dx) > 2 * Math.abs(start.clientY - end.clientY)) swipe(Math.sign(dx));
    start = null;
  });
  // Safari exposes trackpad magnification through gesture events.
  ui("journalLibrary").addEventListener("gesturestart", event => {
    if (state.settings.journalGestures === false) return;
    event.preventDefault();
    handled = false;
  });
  ui("journalLibrary").addEventListener("gesturechange", event => {
    if (state.settings.journalGestures === false) return;
    event.preventDefault();
    if (!handled && Math.abs(event.scale - 1) > .15) {
      handled = true;
      zoomLibrary(Math.sign(event.scale - 1),event.target);
    }
  });
}

function setupSectionIcons() {
  const paths = {
    today: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19m0-14-1.5 1.5M6.5 17.5 5 19M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
    life: "M3 10 12 3l9 7v10H3ZM10 20v-6h4v6",
    map: "M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2ZM9 3v15m6-12v15",
    brain: "M4 4h16v13H9l-5 4ZM8 9h8m-8 4h5",
    calendar: "M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2",
    time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
    habits: "M21 12a9 9 0 1 1-6-8.5M8 11.5l3.5 3.5L21 5",
    finance: "M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v3h5",
    exams: "M5 3h14v18H5ZM9 8h6m-6 4h6m-6 4h3",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6"
  };
  for (const button of [...els.appNav.children, ui("findAtlas")]) {
    const name = button.dataset.appView || "search";
    button.title = name === "search" ? "Search" : button.textContent.trim();
    button.setAttribute("aria-label",button.title);
    button.insertAdjacentHTML("afterbegin", '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[name] + '"/></svg>');
  }
  ui("findAtlas").querySelector("kbd").textContent = /Mac/.test(navigator.platform) ? "⌘ K" : "Ctrl K";
  ui("studioLauncher").setAttribute("aria-label","Workspace");
  els.addRootTopic.setAttribute("aria-label","New life area");
}
