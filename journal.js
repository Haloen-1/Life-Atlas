/* Journal and reminder UI share the atlas state and its JSON backup. */
const journalEl = (id) => document.getElementById(id);
let journalCalendar;
let journalFocusMode = "";
let journalReminderChannel = "bedtime";
const journalPrompts = [
  "What stuck with you today?",
  "What small moment would you like to remember?",
  "What felt a little easier today?",
  "What surprised you today?",
  "What have you been turning over in your mind?",
  "When did you feel most like yourself today?",
  "What made you pause today?",
  "What would you like to leave on this page tonight?",
  "What did you notice that you might usually miss?",
  "What felt worth your time today?",
  "What would you tell a friend about today?",
  "What are you curious about right now?"
];
function updateJournalPrompt() {
  const key = journalEl("journalDate")?.value || todayKey();
  const day = Math.floor(Date.parse(key + "T12:00:00Z") / 86400000);
  journalEl("journalBody").placeholder = state.settings.rotatingJournalPrompts === false
    ? journalPrompts[0] : journalPrompts[((day % journalPrompts.length) + journalPrompts.length) % journalPrompts.length];
  journalEl("journalHint").textContent = journalEl("journalBody").placeholder;
}
const reminderSettingKey = channel => channel === "wake" ? "wakeReminder" : "journalReminder";

function setJournalFocus(mode = "") {
  journalFocusMode = mode;
  document.body.classList.toggle("journal-focus", Boolean(mode));
  document.body.dataset.journalChannel = mode;
  journalEl("journalQuietHeader").hidden = !mode;
  journalEl("journalQuietTitle").textContent = mode === "wake" ? "Good morning" : "Evening journal";
  if (journalCalendar) updateJournalTimeLabels();
}

function openJournalChannel(channel = "bedtime", fromReminder = true) {
  toggleStudioDrawer(false);
  state.settings.visibleSections.time = true;
  openAppView("time");
  selectScheduleView("journal");
  const day = new Date(todayKey() + "T12:00:00");
  if (channel === "wake") {
    const bed = state.journalEntries?.[todayKey()]?.bed;
    const now = new Date(), currentTime = now.getHours() * 60 + now.getMinutes();
    const bedtime = bed ? Number(bed.slice(0, 2)) * 60 + Number(bed.slice(3)) : Infinity;
    // A journal written after midnight already belongs to this calendar date.
    if (!(bedtime < 12 * 60 && bedtime <= currentTime)) day.setDate(day.getDate() - 1);
  }
  journalEl("journalDate").value = dateKey(day);
  const quiet = channel === "wake" || !fromReminder || state.settings.quietJournalReminders !== false;
  setJournalFocus(quiet ? channel : "");
  renderJournalEntry();
  if (channel !== "wake") journalEl("journalBody").focus({preventScroll:true});
}

function updateJournalTimeLabels() {
  for (const name of ["Bed", "Wake"]) {
    const value = journalEl("journal" + name).value;
    journalEl("journal" + name + "Button").textContent = value ? formatTime(value) : "Set time";
  }
  const key = journalEl("journalDate")?.value || todayKey();
  journalEl("journalQuietDate").textContent = (journalFocusMode === "wake" ? "Night of " : "") +
    new Date(key + "T12:00").toLocaleDateString(undefined, {weekday:"long", month:"long", day:"numeric"});
}

function selectScheduleView(view) {
  const journal = view === "journal";
  if (!journal) setJournalFocus();
  const wasLibrary = !journalEl("journalLibrary").hidden;
  if (wasLibrary && view !== "library" && state.settings.rememberScroll !== false) scrollMemory.set("library", scrollY);
  if (state.appView === "time" && state.settings.lastScheduleView !== view) {
    state.settings.lastScheduleView = view;
    saveState();
  }
  journalEl("weeklyView").hidden = view !== "week";
  journalEl("journalView").hidden = !journal;
  journalEl("journalLibrary").hidden = view !== "library";
  document.querySelectorAll("[data-schedule-view]").forEach((button) => {
    const active = button.dataset.scheduleView === view;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  if (view === "library") {
    renderJournalLibrary();
    const selected = journalEl("journalDate")?.value;
    const tile = [...journalEl("libraryEntries").querySelectorAll("[data-period]")].find(button => selected?.startsWith(button.dataset.period));
    tile?.focus({preventScroll:true});
    if (!wasLibrary && state.settings.rememberScroll !== false && scrollMemory.has("library")) window.scrollTo(0, scrollMemory.get("library"));
  }
  if (view === "week") scrollToCurrentTime();
  if (!journal) return;
  if (!journalCalendar) {
    const host = journalEl("journalDateControl");
    for (const original of [journalEl("habitDate").parentElement, journalEl("habitCalendar")]) {
      const copy = original.cloneNode(true);
      for (const el of [copy, ...copy.querySelectorAll("[id], [aria-controls]")]) {
        if (el.id) el.id = el.id.replace(/^habit/, "journal");
        if (el.hasAttribute("aria-controls")) el.setAttribute("aria-controls", el.getAttribute("aria-controls").replace(/^habit/, "journal"));
      }
      copy.setAttribute("aria-label", "Journal date");
      host.append(copy);
    }
    journalEl("journalDate").value = todayKey();
    journalCalendar = setupHabitCalendar(journalEl("journalDate"), "journal",
      date => state.settings.showJournalStars !== false && state.journalEntries?.[date]?.starred);
    journalEl("journalDate").addEventListener("change", renderJournalEntry);
  }
  renderJournalEntry();
}

function revealJournalContent(element) {
  if (!state.settings.gentleMotion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.getAnimations().filter(animation => animation.id === "journal-change").forEach(animation => animation.cancel());
  element.animate([{opacity:0.72}, {opacity:1}], {id:"journal-change", duration:150, easing:"ease-out"});
}

function sizeJournalPage() {
  if (CSS.supports("field-sizing", "content")) return;
  const field = journalEl("journalBody");
  if (state.settings.growJournal === false) {
    field.style.height = "";
    return;
  }
  if (!field.offsetWidth) return;
  // Keep the viewport still while measuring a shrinking draft in older WebKit.
  const top = scrollY;
  field.style.height = "auto";
  field.style.height = (field.scrollHeight + field.offsetHeight - field.clientHeight) + "px";
  if (scrollY !== top) window.scrollTo({top, behavior:"instant"});
}

function renderJournalEntry() {
  updateJournalPrompt();
  const key = journalEl("journalDate").value;
  const body = journalEl("journalBody");
  if (body.dataset.entryDate && body.dataset.entryDate !== key) revealJournalContent(body);
  body.dataset.entryDate = key;
  const entry = state.journalEntries?.[key] || {};
  const star = journalEl("journalStar");
  star.hidden = state.settings.showJournalStars === false;
  star.setAttribute("aria-pressed", String(entry.starred === true));
  star.textContent = entry.starred ? "★" : "☆";
  if (body.value !== (entry.body || "")) body.value = entry.body || "";
  sizeJournalPage();
  journalEl("journalBed").value = entry.bed || "";
  journalEl("journalWake").value = entry.wake || "";
  journalEl("journalSaved").textContent = entry.updatedAt ? "Saved on this device" : "";
  showJournalDuration();
  journalCalendar.sync();
  updateJournalTimeLabels();
}

function showJournalDuration() {
  const bed = journalEl("journalBed").value, wake = journalEl("journalWake").value;
  journalEl("journalDuration").textContent = bed && wake ? formatDuration(sleepDurationMinutes({ start: bed, end: wake })) : "";
}

function saveJournalEntry() {
  const key = journalEl("journalDate").value;
  state.journalEntries ||= {};
  const entry = { ...state.journalEntries[key], body: journalEl("journalBody").value, bed: journalEl("journalBed").value, wake: journalEl("journalWake").value, updatedAt: Date.now() };
  if (journalEl("journalStar").getAttribute("aria-pressed") === "true") entry.starred = true;
  else delete entry.starred;
  if (entry.body || entry.bed || entry.wake || entry.starred) state.journalEntries[key] = entry;
  else delete state.journalEntries[key];
  showJournalDuration();
  updateJournalTimeLabels();
  try { saveState(); journalEl("journalSaved").textContent = "Saved on this device"; }
  catch { journalEl("journalSaved").textContent = "Could not save. Export a backup before closing."; }
}

let libraryStarredOnly = false;
function renderJournalLibrary() {
  const zoom = state.settings.journalLibraryZoom;
  const stars = state.settings.showJournalStars !== false;
  if (!stars) libraryStarredOnly = false;
  journalEl("journalStarFilter").hidden = !stars;
  journalEl("journalStarFilter").setAttribute("aria-pressed", String(libraryStarredOnly));
  for (const button of journalEl("libraryZoom").children) {
    const active = button.dataset.zoom === zoom;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  const host = journalEl("libraryEntries");
  const grouping = zoom + (libraryStarredOnly ? "-starred" : "");
  if (host.dataset.grouping && host.dataset.grouping !== grouping) revealJournalContent(host);
  host.dataset.grouping = grouping;
  host.replaceChildren();
  const periods = new Map();
  const length = { years: 4, months: 7, days: 10 }[zoom];
  const query = state.settings.libraryTools === false ? "" : journalEl("librarySearch").value.trim().toLowerCase();
  host.dataset.zoom = zoom;
  for (const date of Object.keys(state.journalEntries || {}).sort().reverse()) {
    const entry = state.journalEntries[date];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !entry || !(entry.body?.trim() || stars && entry.starred)) continue;
    if (libraryStarredOnly && !entry.starred) continue;
    if (query && !(date + " " + entry.body + " " + new Date(date + "T12:00").toLocaleDateString(undefined,
      {month:"long", day:"numeric", year:"numeric"})).toLowerCase().includes(query)) continue;
    const key = date.slice(0, length);
    if (!periods.has(key)) periods.set(key, []);
    periods.get(key).push({ date, entry });
  }
  if (!periods.size) {
    const message = document.createElement("p");
    message.textContent = query ? "No matching journal entries." : libraryStarredOnly ? "Star a journal day to see it here." : "Your written entries will appear here.";
    host.append(message);
    syncLibraryTimeline();
    return;
  }
  let grid, previousGroup;
  for (const [period, entries] of periods) {
    const {date} = entries[0];
    const day = new Date(date + "T12:00");
    const group = zoom === "days" ? period.slice(0, 7) : zoom === "months" ? period.slice(0, 4) : "";
    if (group !== previousGroup) {
      if (group) {
        const heading = document.createElement("h4");
        heading.textContent = zoom === "months" ? group : day.toLocaleDateString(undefined, {year:"numeric", month:"long"});
        host.append(heading);
      }
      grid = document.createElement("div");
      grid.className = "library-grid";
      host.append(grid);
      previousGroup = group;
    }
    const tile = document.createElement("button");
    tile.type = "button";
    tile.dataset.period = period;
    const title = document.createElement("strong");
    title.textContent = zoom === "years" ? period : day.toLocaleDateString(undefined,
      zoom === "months" ? {month:"long"} : {weekday:"short", month:"short", day:"numeric"});
    const featured = (stars && entries.find(item => item.entry.starred)) || entries[0];
    const excerpt = document.createElement("span");
    excerpt.textContent = featured.entry.body?.trim().slice(0, 240) || "Starred day";
    tile.append(title, excerpt);
    if (zoom !== "days") {
      const count = document.createElement("small");
      count.textContent = entries.length + (entries.length === 1 ? " day" : " days");
      tile.append(count);
    }
    if (stars && featured.entry.starred) {
      const mark = document.createElement("span");
      mark.className = "library-star";
      mark.textContent = "★";
      mark.setAttribute("aria-label", "Starred");
      tile.append(mark);
    }
    tile.addEventListener("click", () => {
      if (zoom === "days") {
        const box = tile.getBoundingClientRect();
        openJournalDate(date);
        if (motionAllowed() && state.settings.motionStyle !== "subtle") {
          const paper = journalEl("journalView");
          const bounds = paper.getBoundingClientRect();
          paper.animate([{transformOrigin:(box.left - bounds.left) + "px 0",transform:"scale(.97)"}, {transform:"none"}],
            {duration:220,easing:"ease-out"});
        }
      } else {
        setLibraryZoom(zoom === "years" ? "months" : "days", tile);
        host.querySelector('[data-period^="' + period + '"]').focus();
      }
    });
    grid.append(tile);
  }
  syncLibraryTimeline();
}

function setLibraryZoom(zoom, anchor) {
  const previous = state.appView === "time" && !journalEl("journalLibrary").hidden && libraryZoomAnchor(anchor);
  state.settings.journalLibraryZoom = zoom;
  journalEl("journalLibraryZoom").value = zoom;
  syncAtlasSelects();
  saveState();
  renderJournalLibrary();
  if (previous) restoreLibraryZoom(previous);
}

function setupJournalTimeWheels() {
  const popup = document.createElement("div");
  popup.id = "journalTimePopover";
  popup.className = "journal-time-popover";
  popup.setAttribute("popover", "auto");
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "Journal time");
  popup.innerHTML = '<div class="journal-wheel-heading"><strong id="journalWheelTitle">Went to bed</strong><button type="button" aria-label="Close time picker">&times;</button></div><div class="time-wheel" id="journalTimeWheel"></div><button type="button" class="journal-time-clear">Clear time</button>';
  document.body.append(popup);
  const wheel = journalEl("journalTimeWheel");
  let target, trigger, scrollTimer, scrolling = false;
  const commit = (part, value) => {
    if (!target) return;
    const time = parseTimeValue(target.value || (["journalBed","sleepStart"].includes(target.id) ? "22:00" : "07:00"));
    if (part === "hour") time.hour12 = Number(value);
    if (part === "minute") time.minute = value;
    if (part === "period") time.period = value;
    target.value = toTimeValue(time.hour12, time.minute, time.period);
    syncTimeWheel(wheel, target.value, {center:false});
    wheel.querySelectorAll("[data-value]").forEach(button => button.setAttribute("aria-pressed", String(button.classList.contains("active"))));
    target.dispatchEvent(new Event("input", {bubbles:true}));
    target.dispatchEvent(new Event("change", {bubbles:true}));
  };
  const position = () => {
    if (!trigger || !popup.matches(":popover-open")) return;
    const rect = trigger.getBoundingClientRect();
    popup.style.left = Math.max(12, Math.min(rect.left, innerWidth - popup.offsetWidth - 12)) + "px";
    popup.style.top = Math.max(12, Math.min(rect.bottom + 8, innerHeight - popup.offsetHeight - 12)) + "px";
  };
  const titles = {
    journalBed:"Went to bed", journalWake:"Woke up", sleepStart:"Sleep", wakeTime:"Wake",
    timeBlockStart:"Block start", timeBlockEnd:"Block end", habitNewTime:"Habit time",
    habitEditTime:"Habit time", jrTime:"Reminder time", macJournalTime:"Open Life Atlas"
  };
  for (const [id, title] of Object.entries(titles)) {
    const field = journalEl(id);
    let button = journalEl(id + "Button");
    if (!button) {
      const wrap = document.createElement("span");
      wrap.className = "clock-input";
      button = document.createElement("button");
      button.type = "button";
      button.id = id + "Wheel";
      button.title = "Choose " + title.toLowerCase();
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-haspopup", "dialog");
      button.innerHTML = '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M10 5v5l3 2"/></svg>';
      field.replaceWith(wrap);
      wrap.append(field, button);
    }
    const fallback = id === "journalBed" || id === "sleepStart" ? "22:00" : "07:00";
    button.setAttribute("aria-controls", popup.id);
    button.addEventListener("click", () => {
      if (popup.matches(":popover-open") && trigger === button) { popup.hidePopover(); return; }
      if (popup.matches(":popover-open")) popup.hidePopover();
      const parent = field.closest("dialog") || document.body;
      if (popup.parentElement !== parent) parent.append(popup);
      popup.setAttribute("aria-label", title);
      popup.querySelector(".journal-time-clear").hidden = field.required;
      target = field; trigger = button; scrolling = false; clearTimeout(scrollTimer);
      journalEl("journalWheelTitle").textContent = title;
      renderTimeWheel(wheel, target.value || fallback);
      popup.showPopover(); position();
      requestAnimationFrame(() => {
        wheel.querySelectorAll("[data-time-part]").forEach(column => {
          column.style.position = "relative";
          column.setAttribute("role", "group");
          column.setAttribute("aria-label", column.dataset.timePart);
        });
        syncTimeWheel(wheel, target.value || fallback);
        wheel.querySelectorAll("[data-value]").forEach(el => el.setAttribute("aria-pressed", String(el.classList.contains("active"))));
      });
    });
  }
  wheel.addEventListener("click", event => {
    const button = event.target.closest("[data-value]");
    if (!button) return;
    scrolling = false; clearTimeout(scrollTimer);
    preserveTimeWheelScroll(wheel, () => commit(button.closest("[data-time-part]").dataset.timePart, button.dataset.value));
  });
  wheel.addEventListener("wheel", () => { scrolling = true; }, {passive:true});
  wheel.addEventListener("touchmove", () => { scrolling = true; }, {passive:true});
  wheel.addEventListener("scroll", event => {
    const column = event.target.closest("[data-time-part]");
    if (!scrolling || !column) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!scrolling || !popup.matches(":popover-open")) return;
      const bounds = column.getBoundingClientRect(), center = bounds.top + bounds.height / 2;
      const nearest = [...column.querySelectorAll("button")].reduce((best, button) => {
        const rect = button.getBoundingClientRect(), distance = Math.abs(rect.top + rect.height / 2 - center);
        return !best || distance < best.distance ? {button,distance} : best;
      }, null);
      if (nearest) commit(column.dataset.timePart, nearest.button.dataset.value);
      scrolling = false;
    }, 180);
  }, true);
  popup.querySelector(".journal-wheel-heading button").onclick = () => { popup.hidePopover(); trigger?.focus(); };
  popup.querySelector(".journal-time-clear").onclick = () => {
    clearTimeout(scrollTimer); scrolling = false;
    target.value = ""; target.dispatchEvent(new Event("input", {bubbles:true})); popup.hidePopover(); trigger?.focus();
  };
  popup.addEventListener("toggle", event => {
    if (event.newState === "closed") { scrolling = false; clearTimeout(scrollTimer); }
  });
  window.addEventListener("resize", position);
}

function syncMacJournalSchedule() {
  const time = journalEl("macJournalTime");
  time.value = state.settings.macJournalTime || state.settings.journalReminder?.time || "21:00";
  if (!time.value) time.value = "21:00";
  journalEl("macJournalApply").href = "lifeatlas-journal://daily?time=" + encodeURIComponent(time.value);
}

function setupJournal() {
  const mac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;
  journalEl("macJournalSchedule").hidden = !mac;
  document.querySelectorAll("[data-windows-reminder]").forEach(el => el.hidden = mac);
  const macTime = journalEl("macJournalTime");
  macTime.addEventListener("input", () => {
    const apply = journalEl("macJournalApply");
    if (!macTime.validity.valid) {
      apply.removeAttribute("href");
      return;
    }
    state.settings.macJournalTime = macTime.value;
    saveState();
    syncMacJournalSchedule();
  });
  journalEl("librarySearch").addEventListener("input", renderJournalLibrary);
  setupJournalTimeWheels();
  journalEl("journalBody").addEventListener("input", sizeJournalPage);
  window.addEventListener("resize", sizeJournalPage);
  journalEl("journalStar").addEventListener("click", event => {
    const star = event.currentTarget;
    const starred = star.getAttribute("aria-pressed") !== "true";
    star.setAttribute("aria-pressed", String(starred));
    star.textContent = starred ? "★" : "☆";
    saveJournalEntry();
  });
  journalEl("journalStarFilter").addEventListener("click", () => {
    libraryStarredOnly = !libraryStarredOnly;
    renderJournalLibrary();
  });
  journalEl("libraryZoom").addEventListener("click", event => {
    if (event.target.dataset.zoom) setLibraryZoom(event.target.dataset.zoom);
  });
  journalEl("journalLibraryZoom").addEventListener("change", event => setLibraryZoom(event.target.value));
  journalEl("showJournalStars").addEventListener("change", event => {
    state.settings.showJournalStars = event.target.checked;
    saveState();
    journalEl("journalStar").hidden = !event.target.checked;
    renderJournalLibrary();
  });
  const promptsToggle = journalEl("rotatingJournalPrompts");
  promptsToggle.checked = state.settings.rotatingJournalPrompts !== false;
  promptsToggle.addEventListener("change", () => {
    state.settings.rotatingJournalPrompts = promptsToggle.checked;
    saveState();
    updateJournalPrompt();
  });
  const quietToggle = journalEl("quietJournalReminders");
  quietToggle.checked = state.settings.quietJournalReminders !== false;
  quietToggle.addEventListener("change", () => { state.settings.quietJournalReminders = quietToggle.checked; saveState(); });
  journalEl("journalFullApp").addEventListener("click", () => {
    setJournalFocus();
    history.replaceState(null, "", location.pathname + location.search + "#journal");
    journalEl("journalBody").focus({preventScroll:true});
  });
  journalEl("workspaceQuietJournal").addEventListener("click", () => openJournalChannel("bedtime", false));
  journalEl("journalReminderChannels").addEventListener("click", event => {
    const channel = event.target.closest("[data-reminder-channel]")?.dataset.reminderChannel;
    if (!channel || channel === journalReminderChannel) return;
    // Keep each channel's unfinished form edits while switching tabs.
    reminderFormDrafts[journalReminderChannel] = readReminderForm();
    journalReminderChannel = channel;
    renderReminderSettings();
  });
  journalEl("defaultBlockMinutes").addEventListener("change", () => { state.settings.blockMinutes = Number(journalEl("defaultBlockMinutes").value); saveState(); });
  const last = state.settings.lastScheduleView;
  selectScheduleView(state.appView === "time" && ["journal","library"].includes(last) ? last : "week");
  journalEl("scheduleViews").addEventListener("click", (event) => {
    const view = event.target.closest("[data-schedule-view]")?.dataset.scheduleView;
    if (view) selectScheduleView(view);
  });
  for (const id of ["journalBody", "journalBed", "journalWake"]) journalEl(id).addEventListener("input", saveJournalEntry);
  journalEl("journalTrends").addEventListener("click", openSleepTrendModal);
  const visit = (view) => {
    setJournalFocus();
    toggleStudioDrawer(false);
    state.settings.visibleSections.time = true;
    openAppView("time");
    selectScheduleView(view);
    saveState();
  };
  journalEl("workspaceJournal").addEventListener("click", () => visit("journal"));
  journalEl("workspaceJournalLibrary").addEventListener("click", () => visit("library"));
  journalEl("workspaceWeek").addEventListener("click", () => visit("week"));
  journalEl("workspaceReminders").addEventListener("click", () => setStudioTab("permissions"));
  journalEl("journalReminders").addEventListener("click", () => {
    toggleStudioDrawer(true);
    setStudioTab("permissions");
    journalEl("jrEnabled").focus();
  });
  journalEl("jrNativeTest").addEventListener("click", () => {
    journalEl("jrStatus").textContent = "Allow Windows to open the installed reminder helper if prompted. If no banner appears, check Life Atlas banner settings and Do not disturb.";
  });
  for (let day = 0; day < 7; day++) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.day = day;
    button.setAttribute("aria-label", weekdayName(day));
    button.textContent = weekdayName(day).slice(0, 1);
    button.addEventListener("click", () => button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true")));
    journalEl("jrDays").append(button);
  }
  journalEl("jrFrequency").addEventListener("change", () => { journalEl("jrDays").hidden = journalEl("jrFrequency").value !== "week"; });
  journalEl("jrDailySchedule").addEventListener("click", () => {
    const daily = reminderDefaults();
    journalEl("jrEnabled").checked = true;
    journalEl("jrTime").value = daily.time;
    journalEl("jrFrequency").value = daily.frequency;
    journalEl("jrInterval").value = daily.interval;
    journalEl("jrStart").value = daily.start;
    journalEl("jrEnd").value = "";
    journalEl("jrDays").hidden = true;
    journalEl("jrStatus").textContent = "Save reminder to apply the daily schedule.";
    syncAtlasSelects();
  });
  journalEl("journalReminderForm").addEventListener("submit", saveJournalReminder);
  journalEl("jrExport").addEventListener("click", exportJournalReminder);
  journalEl("jrWindowsExport").addEventListener("click", exportWindowsJournalReminder);
  journalEl("jrTest").addEventListener("click", testJournalReminder);
  const popup = document.createElement("aside");
  popup.id = "journalReminderPopup";
  popup.className = "journal-reminder-popup";
  popup.hidden = true;
  popup.setAttribute("role", "alert");
  popup.innerHTML = '<img src="icon.svg" alt="" width="40" height="40"><div><strong>Life Atlas</strong><p id="journalReminderMessage">A moment for your journal.</p><button class="ghost-button compact" type="button" id="journalReminderOpen">Open journal</button></div><button type="button" class="journal-reminder-close" id="journalReminderDismiss" aria-label="Dismiss journal reminder">&#215;</button>';
  document.body.append(popup);
  journalEl("journalReminderDismiss").addEventListener("click", () => { popup.hidden = true; });
  journalEl("journalReminderOpen").addEventListener("click", () => { popup.hidden = true; openJournalChannel(popup.dataset.channel || "bedtime"); });
  setInterval(checkJournalReminder, 15000);
  window.addEventListener("focus", checkJournalReminder);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkJournalReminder(); });
  const openFromNotification = () => {
    if (location.hash === "#journal") visit("journal");
    if (location.hash === "#journal-night") openJournalChannel("bedtime");
    if (location.hash === "#journal-wake") openJournalChannel("wake");
  };
  window.addEventListener("hashchange", openFromNotification);
  navigator.serviceWorker?.addEventListener("message", (event) => {
    if (event.data === "open-journal") openJournalChannel("bedtime");
    if (event.data === "open-journal-wake") openJournalChannel("wake");
  });
  openFromNotification();
  checkJournalReminder();
}

function bindBlockSelection(lane, range) {
  lane.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest(".time-block")) return;
    const pointer = event.pointerId;
    const minute = (y) => {
      const rect = lane.getBoundingClientRect();
      return Math.max(range.start, Math.min(range.end, snapTimeMinutes(range.start + (y - rect.top) / rect.height * (range.end - range.start))));
    };
    const anchor = minute(event.clientY);
    let a, b;
    const preview = document.createElement("div");
    preview.className = "schedule-selection";
    const update = (y) => {
      const current = minute(y);
      a = Math.min(anchor, current, range.end - 5);
      b = Math.max(a + 5, current, anchor);
      if (current === anchor) b = Math.min(range.end, a + (state.settings.blockMinutes || 60));
      preview.style.top = (a - range.start) / (range.end - range.start) * 100 + "%";
      preview.style.height = (b - a) / (range.end - range.start) * 100 + "%";
      preview.textContent = formatMinute(a) + " - " + formatMinute(b % 1440);
    };
    const clear = () => {
      lane.onpointermove = lane.onpointerup = lane.onpointercancel = lane.onlostpointercapture = null;
      preview.remove();
      if (lane.hasPointerCapture(pointer)) lane.releasePointerCapture(pointer);
    };
    event.preventDefault();
    lane.setPointerCapture(pointer);
    lane.append(preview);
    update(event.clientY);
    lane.onpointermove = (e) => { if (e.pointerId === pointer) update(e.clientY); };
    lane.onpointerup = (e) => { if (e.pointerId === pointer) { update(e.clientY); clear(); beginNewTimeBlock(a, b); } };
    lane.onpointercancel = lane.onlostpointercapture = clear;
  };
}

function reminderDefaults(channel = "bedtime") {
  return { enabled: channel === "bedtime", inApp: true, catchUp: channel !== "wake", openTarget: location.protocol === "file:" ? "laptop" : "website", time: channel === "wake" ? "07:00" : "21:00", frequency: "day", interval: 1, days: [0,1,2,3,4,5,6], start: todayKey(), end: "" };
}

const reminderFormDrafts = {};
function renderReminderSettings() {
  syncMacJournalSchedule();
  const r = { ...reminderDefaults(journalReminderChannel), ...state.settings[reminderSettingKey(journalReminderChannel)], ...reminderFormDrafts[journalReminderChannel] };
  journalEl("journalReminderChannels").querySelectorAll("button").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.reminderChannel === journalReminderChannel)));
  journalEl("jrEnabledLabel").textContent = journalReminderChannel === "wake" ? "Wake-up reminder" : "Bedtime reminder";
  journalEl("jrDailySchedule").hidden = journalReminderChannel === "wake";
  journalEl("jrNativeTest").href = journalReminderChannel === "wake" ? "lifeatlas-wake-test:send" : "lifeatlas-reminder-test:send";
  journalEl("jrEnabled").checked = r.enabled;
  journalEl("jrInApp").checked = r.inApp !== false;
  journalEl("jrCatchUp").checked = r.catchUp !== false;
  journalEl("jrOpenTarget").value = r.openTarget;
  for (const [id, value] of [["jrTime",r.time],["jrInterval",r.interval],["jrFrequency",r.frequency],["jrStart",r.start],["jrEnd",r.end]]) journalEl(id).value = value;
  journalEl("jrDays").hidden = r.frequency !== "week";
  journalEl("jrDays").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(r.days.includes(Number(b.dataset.day)))));
  const permission = window.Notification?.permission;
  journalEl("jrStatus").textContent = permission === "denied" ? "Desktop alerts are blocked. In-app reminders remain available." : permission !== "granted" ? "Desktop permission is not enabled. Test reminder can request it." : "Desktop alerts are allowed. Focus can silence banners.";
  syncAtlasSelects();
}

function readReminderForm() {
  if (!journalEl("journalReminderForm").reportValidity()) return null;
  const r = { enabled: journalEl("jrEnabled").checked, inApp: journalEl("jrInApp").checked, catchUp: journalEl("jrCatchUp").checked,
    openTarget: journalEl("jrOpenTarget").value,
    time: journalEl("jrTime").value, frequency: journalEl("jrFrequency").value,
    interval: journalEl("jrInterval").valueAsNumber, start: journalEl("jrStart").value, end: journalEl("jrEnd").value,
    days: [...journalEl("jrDays").querySelectorAll('[aria-pressed="true"]')].map(b => Number(b.dataset.day)) };
  if (r.end && r.end < r.start || r.frequency === "week" && !r.days.length) {
    journalEl("jrStatus").textContent = r.end && r.end < r.start ? "End date must be on or after the start." : "Choose at least one weekday.";
    return null;
  }
  return r;
}

async function saveJournalReminder(event) {
  event.preventDefault();
  const channel = journalReminderChannel;
  const r = readReminderForm();
  if (!r) return;
  state.settings[reminderSettingKey(channel)] = r;
  delete reminderFormDrafts[channel];
  saveState();
  renderReminderSettings();
  checkJournalReminder();
  let blocked = false;
  if (r.enabled) {
    try {
      const permission = window.Notification?.permission;
      blocked = !permission || (permission === "default" ? await Notification.requestPermission() : permission) !== "granted";
    } catch { blocked = true; }
  }
  if (channel !== journalReminderChannel || state.settings[reminderSettingKey(channel)] !== r) return;
  journalEl("jrStatus").textContent = blocked ? "Schedule saved. Desktop permission is blocked; in-app reminders are still enabled if selected." : r.enabled ? "Reminder saved. Browser alerts need Life Atlas open." : "Schedule saved. Reminders are off.";
}

function reminderMatches(r, date) {
  if (date < r.start || r.end && date > r.end) return false;
  const first = new Date(r.start + "T12:00"), day = new Date(date + "T12:00");
  const ordinal = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  const days = ordinal(day) - ordinal(first);
  if (r.frequency === "day") return days % r.interval === 0;
  if (r.frequency === "week") return Math.floor((days + first.getDay()) / 7) % r.interval === 0 && r.days.includes(day.getDay());
  const months = (day.getFullYear() - first.getFullYear()) * 12 + day.getMonth() - first.getMonth();
  return day.getDate() === first.getDate() && months % (r.interval * (r.frequency === "year" ? 12 : 1)) === 0;
}

let journalNotifying = false;
function showJournalReminderPopup(test = false, channel = "bedtime") {
  const popup = journalEl("journalReminderPopup");
  popup.dataset.channel = channel;
  journalEl("journalReminderMessage").textContent = channel === "wake" ? "Good morning. When did you wake up?" : test ? "Your reminder preview." : "A moment for your journal.";
  journalEl("journalReminderOpen").textContent = channel === "wake" ? "Log wake-up time" : "Open journal";
  popup.hidden = false;
  if (state.settings.gentleMotion !== false && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    popup.getAnimations().forEach(animation => animation.cancel());
    popup.animate([{opacity:0,transform:"translateX(24px)"},{opacity:1,transform:"none"}],
      {duration:240,easing:"cubic-bezier(.2,.8,.2,1)"});
  }
}

async function deliverJournalReminder(r, test = false, channel = "bedtime") {
  let visible = false, desktop = false;
  if (r.inApp !== false && !document.hidden) { showJournalReminderPopup(test, channel); visible = true; }
  if (window.Notification?.permission === "granted") {
    const title = channel === "wake" ? "Life Atlas Morning" : "Life Atlas Journal";
    const options = {body:channel === "wake" ? "Good morning. When did you wake up?" : test ? "Your journal reminder is ready." : "A moment for your journal.",tag:"life-atlas-" + channel + (test ? "-test" : ""),
      icon:"icon.svg",requireInteraction:true,silent:false,data:{journal:true,channel}};
    try {
      const reg = location.protocol !== "file:" && await navigator.serviceWorker?.getRegistration();
      if (reg?.active) await reg.showNotification(title,options);
      else {
        const alert = new Notification(title,options);
        alert.onclick = () => { window.focus(); openJournalChannel(channel); alert.close(); };
      }
      desktop = true;
    } catch {
      journalEl("jrStatus").textContent = "Check notification permissions for Life Atlas in your browser and system settings.";
    }
  }
  return {visible,desktop};
}

async function testJournalReminder() {
  const button = journalEl("jrTest");
  button.disabled = true;
  try {
    try { if (window.Notification?.permission === "default") await Notification.requestPermission(); } catch {}
    const result = await deliverJournalReminder({inApp:journalEl("jrInApp").checked},true,journalReminderChannel);
    journalEl("jrStatus").textContent = result.desktop
      ? "Test sent. If no banner appears, check notification settings and Focus."
      : result.visible ? "In-app test shown. Desktop alerts need browser and system permission."
      : "No notification could be shown. Enable the in-app popup or allow desktop notifications.";
  } catch { journalEl("jrStatus").textContent = "The test could not request desktop permission. Check site notification settings."; }
  finally { button.disabled = false; }
}

async function checkJournalReminder(now = new Date()) {
  if (!(now instanceof Date)) now = new Date();
  if (journalNotifying) return;
  journalNotifying = true;
  try {
    for (const channel of ["bedtime", "wake"]) await checkReminderChannel(now, channel);
  } finally { journalNotifying = false; }
}

async function checkReminderChannel(now, channel) {
  const r = state.settings[reminderSettingKey(channel)];
  if (!r?.enabled) return;
  const date = dateKey(now), due = new Date(date + "T" + r.time);
  if (!reminderMatches(r, date) || now < due || r.catchUp === false && now - due >= 60000) return;
  const slot = date + "T" + r.time, key = STORAGE_KEY + (channel === "wake" ? "-wake-delivered" : "-journal-delivered");
  if (localStorage.getItem(key) === slot) return;
  try {
    const result = await deliverJournalReminder(r, false, channel);
    if (result.visible || result.desktop) localStorage.setItem(key, slot);
  } catch { journalEl("jrStatus").textContent = "Desktop delivery failed. Check system and site notification permissions."; }
}

function exportJournalReminder() {
  const r = readReminderForm();
  if (!r) return;
  const first = new Date(r.start + "T12:00");
  // Weekly DTSTART must be an occurrence of the rule, including for multi-week intervals.
  while (!reminderMatches(r, dateKey(first))) {
    first.setDate(first.getDate() + 1);
    if (r.end && dateKey(first) > r.end) { journalEl("jrStatus").textContent = "No occurrences in this date range."; return; }
  }
  const freq = { day:"DAILY", week:"WEEKLY", month:"MONTHLY", year:"YEARLY" }[r.frequency];
  let rule = "FREQ=" + freq + ";INTERVAL=" + r.interval;
  if (r.frequency === "week") rule += ";WKST=SU;BYDAY=" + r.days.map(i => ["SU","MO","TU","WE","TH","FR","SA"][i]).join(",");
  if (r.end) rule += ";UNTIL=" + r.end.replaceAll("-","") + "T235959";
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Life Atlas//Journal//EN","BEGIN:VEVENT","UID:journal-" + createId() + "@lifeatlas",
    "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g,"").split(".")[0] + "Z","DTSTART:" + dateKey(first).replaceAll("-","") + "T" + r.time.replace(":","") + "00",
    "DURATION:PT5M","SUMMARY:Life Atlas Journal","RRULE:" + rule,"BEGIN:VALARM","ACTION:DISPLAY","TRIGGER:PT0M","DESCRIPTION:Journal reminder","END:VALARM","END:VEVENT","END:VCALENDAR",""];
  const calendar = lines.join("\r\n");
  downloadTextFile("life-atlas-" + journalReminderChannel + "-reminder.ics", journalReminderChannel === "wake" ? calendar.replaceAll("Life Atlas Journal", "Life Atlas Wake-up").replace("DESCRIPTION:Journal reminder", "DESCRIPTION:Wake-up reminder") : calendar, "text/calendar");
}

function exportWindowsJournalReminder() {
  const selected = readReminderForm();
  if (!selected) return;
  const reminder = journalReminderChannel === "bedtime" ? selected : { ...reminderDefaults(), ...state.settings.journalReminder };
  const wakeReminder = journalReminderChannel === "wake" ? selected : { ...reminderDefaults("wake"), ...state.settings.wakeReminder };
  const url = new URL(reminder.openTarget === "website" && location.protocol !== "https:" ? "https://lifeatlas.uk/" : location.href);
  url.hash = "journal-night";
  url.search = "";
  downloadTextFile("life-atlas-windows-reminder.json", JSON.stringify({
    app:"Life Atlas",version:1,url:url.href,reminder,wakeReminder
  },null,2),"application/json");
  journalEl("jrStatus").textContent = "Windows schedule exported. Open Windows setup and select this file to install or update closed-app alerts.";
}
