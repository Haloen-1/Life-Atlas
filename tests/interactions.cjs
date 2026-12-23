const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const artifacts = path.join(root, "test-artifacts");
fs.mkdirSync(artifacts, { recursive: true });
const allowed = new Set(["index.html","atlas-ui.css","atlas-ui.js", "app.js", "styles.css", "controls.js", "controls.css", "area-map.js",
  "vendor/d3.v7.min.js", "journal.js", "habits.js", "quick-capture.js", "manifest.json", "sw.js", "icon.svg"]);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };
const server = http.createServer((request, response) => {
  const name = decodeURIComponent(new URL(request.url, "http://localhost").pathname).replace(/^\//, "") || "index.html";
  if (!allowed.has(name)) { response.writeHead(404); response.end(); return; }
  response.setHeader("Content-Type", types[path.extname(name)] || "application/octet-stream");
  response.end(fs.readFileSync(path.join(root, name)));
});
let browser;
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: "reduce", serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => { errors.push(error.message); console.error("App error:", error.message); });
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForSelector("#childTopics .empty", { state: "attached" });
  assert.equal(await page.locator(".atlas-select-trigger").count(), await page.locator("select").count());
  assert.equal(await page.locator("#subjectTabs .active").innerText(), "Areas");
  assert.deepEqual(await page.locator("#subjectTabs button").allTextContents(), ["Areas", "Tasks", "Notes"]);

  await page.locator("#addRootTopic").click();
  await page.locator("#folderModal .atlas-select-trigger").click();
  await page.locator("#atlas-select-menu [role=option]").filter({ hasText: "Indigo" }).click();
  assert.equal(await page.locator("#folderColorInput").inputValue(), "#5b6f9c");
  await page.locator("#folderNameInput").fill("Photography");
  await page.locator("#folderForm button[type=submit]").click();
  await page.waitForSelector("#folderModal[hidden]", { state: "attached" });
  await page.locator("#addRootTopic").click();
  assert.match(await page.locator("#folderModal .atlas-select-trigger").innerText(), /Sage/);
  await page.locator("#cancelFolderModal").click();
  await page.locator("#childTopics .folder-card").click();
  assert.equal(await page.locator("#subjectTabs .active").innerText(), "Areas");
  await page.locator('#subjectTabs [data-view="homework"]').click();
  assert.equal(await page.locator(".task-panel h3").innerText(), "Tasks");
  await page.locator("#backButton").click();
  await page.locator("#childTopics .folder-card").click();
  assert.equal(await page.locator("#subjectTabs .active").innerText(), "Areas", "reentering area resets tab");
  await page.locator('#subjectTabs [data-view="notes"]').click();
  const editor = page.locator("#topicNotes");
  const legacyNote = "Draft&nbsp;one&amp;amp;nbsp;two\nR&amp;D &lt; 5";
  await page.evaluate((notes) => { currentTopic().notes = notes; render(); }, legacyNote);
  assert.equal(await editor.textContent(), "Draft\u00a0one\u00a0twoR&D < 5");
  assert.equal(await editor.locator("br").count(), 1);
  assert.equal(await page.evaluate(() => currentTopic().notes), legacyNote, "reading does not rewrite an older note");
  await page.evaluate(() => {
    currentTopic().notes = '<ul><li>One&amp;nbsp;step</li></ul><a href="/?q=&amp;nbsp;">Link</a>';
    render();
  });
  assert.equal(await editor.locator("li").textContent(), "One\u00a0step");
  assert.equal(await editor.locator("a").getAttribute("href"), "/?q=&nbsp;", "legacy space repair leaves link attributes alone");
  assert.equal(await page.evaluate(() => notePreview({notes: "&amp;amp;nbsp;<br>"})), "No notes yet");
  await editor.fill("");
  await editor.pressSequentially("R&D  <plan>  &nbsp; ");
  const typed = await editor.textContent();
  assert.equal(typed.replace(/\u00a0/g, " "), "R&D  <plan>  &nbsp; ");
  for (let i = 0; i < 2; i++) {
    await page.locator('#subjectTabs [data-view="topics"]').click();
    await page.locator('#subjectTabs [data-view="notes"]').click();
    assert.equal(await editor.textContent(), typed, "reopening preserves spaces, angle brackets and intentionally typed entity text");
    await editor.press("End");
    await editor.press("x");
    await editor.press("Backspace");
  }
  await page.reload();
  assert.equal((await editor.textContent()).replace(/\u00a0/g, " "), "R&D  <plan>  &nbsp; ", "saved note round-trips across reload");
  assert.equal(await editor.locator("plan").count(), 0);
  await page.locator("#topicTree .tree-row.active").click();
  assert.equal(await page.locator("#subjectTabs .active").innerText(), "Areas", "sidebar reentry resets tab");
  await page.locator("#backButton").click();
  await page.locator("#studioLauncher").click();
  await page.locator("[data-studio-tab=settings]").click();
  await page.locator(".atlas-select:has(#appThemeSelect) .atlas-select-trigger").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("body").getAttribute("data-theme"), "night");
  await page.locator(".atlas-select:has(#appThemeSelect) .atlas-select-trigger").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await page.locator(".atlas-select:has(#areaTabOrderSelect) .atlas-select-trigger").click();
  await page.getByRole("option", { name: "Notes / Tasks / Areas", exact: true }).click();
  assert.deepEqual(await page.locator("#subjectTabs button").allTextContents(), ["Notes", "Tasks", "Areas"]);
  assert.equal(await page.locator("#subjectTabs .active").innerText(), "Areas", "ordering does not switch tabs");
  const before = await page.locator("#studioDrawer").boundingBox();
  const handle = await page.locator("#workspaceResize").boundingBox();
  await page.mouse.move(handle.x + 12, handle.y + 12);
  await page.mouse.down();
  await page.mouse.move(handle.x + 120, handle.y - 60, { steps: 8 });
  await page.mouse.up();
  const after = await page.locator("#studioDrawer").boundingBox();
  assert(after.width > before.width + 70, "workspace width grows");
  await page.locator("#studioLauncher").click();
  await page.waitForSelector("#studioDrawer[hidden]", { state: "attached" });
  await page.locator("#studioLauncher").click();
  await page.waitForSelector("#studioDrawer.is-open");
  assert.equal(Math.round((await page.locator("#studioDrawer").boundingBox()).width), Math.round(after.width));
  await page.screenshot({ path: path.join(artifacts, "workspace.png") });
  await page.locator("#studioLauncher").click();

  await page.locator('.app-nav [data-app-view="habits"]').click();
  await page.evaluate(() => setHabitViewAll(true));
  await page.evaluate(() => { els.habitDate.value = "2024-03-01"; renderHabits(); });
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-02-29", "Left switches to previous day across leap year");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-03-01");
  await page.locator("#habitInput").focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-03-01", "typing field keeps arrow keys");
  await page.locator("#habitDateButton").click();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-03-01", "calendar focus moves without changing selected date");
  await page.keyboard.press("Escape");
  await page.locator("#studioLauncher").click();
  await page.locator("[data-studio-tab=settings]").click();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-03-01", "Workspace suppresses day shortcuts");
  await page.locator("#habitDayShortcuts").uncheck();
  await page.reload();
  await page.locator("#habitDateButton").focus();
  const disabledDate = await page.locator("#habitDate").inputValue();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#habitDate").inputValue(), disabledDate, "disabled setting persists");
  await page.locator("#studioLauncher").click();
  await page.locator("[data-studio-tab=settings]").click();
  assert(!await page.locator("#habitDayShortcuts").isChecked());
  await page.locator("#habitDayShortcuts").check();
  await page.locator("#studioLauncher").click();
  await page.waitForSelector("#studioDrawer[hidden]", {state:"attached"});
  await page.keyboard.press("ArrowLeft");
  assert.notEqual(await page.locator("#habitDate").inputValue(), disabledDate, "re-enabling takes effect");
  await page.locator("#habitToday").click();
  for (const day of [0, 2, 4, 6]) await page.locator('[data-habit-day="' + day + '"]').click();
  await page.locator("#habitInput").fill("Walk outside");
  await page.locator("#habitForm button[type=submit]").click();
  assert.deepEqual(await page.evaluate(() => state.habits[0].days), [1, 3, 5]);
  await page.locator("#habitInput").fill("Read a page");
  await page.locator("#habitForm button[type=submit]").click();
  await page.evaluate(()=>setHabitViewAll(true));
  const cards = page.locator(".habit-card");
  const a = await cards.nth(0).boundingBox(), b = await cards.nth(1).boundingBox();
  await page.mouse.move(a.x + 80, a.y + 25);
  await page.mouse.down();
  await page.mouse.move(b.x + 80, b.y + 25, { steps: 12 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => [...state.habits].sort((a,b) => a.order - b.order)[0].name), "Read a page");
  await page.screenshot({ path: path.join(artifacts, "habits.png") });
  const streaks = await page.evaluate(() => {
    const original = todayKey;
    todayKey = () => "2026-09-28";
    try {
      const habit = { days: [1, 3, 5], createdAt: new Date("2026-09-20T12:00").getTime(),
        completedDates: ["2026-09-21", "2026-09-23", "2026-09-25"] };
      return { current: habitStreak(habit), best: bestHabitStreak(habit),
        off: isHabitMissedOnDate(habit, "2026-09-26"), missed: isHabitMissedOnDate(habit, "2026-09-18"),
        scheduledMiss: isHabitMissedOnDate({ ...habit, completedDates: [] }, "2026-09-25"),
        repaired: habitStreak({ ...habit, completedDates: ["2026-09-21", "2026-09-25"] }),
        legacy: normalizeHabitDays(undefined).length };
    } finally { todayKey = original; }
  });
  assert.deepEqual(streaks, { current: 3, best: 3, off: false, missed: false, scheduledMiss: true, repaired: 1, legacy: 7 });
  const originalHabits = await page.evaluate(() => structuredClone(state.habits));
  await page.evaluate(() => {
    const today = todayKey();
    const weekday = new Date(`${today}T12:00:00`).getDay();
    state.habits = [
      { id: "bulk-pending", name: "Read", days: [0,1,2,3,4,5,6], completedDates: ["2026-01-01"], createdAt: 1 },
      { id: "bulk-done", name: "Walk", days: [0,1,2,3,4,5,6], completedDates: [today], createdAt: 1 },
      { id: "bulk-off", name: "Weekly practice", days: [weekday], completedDates: [], createdAt: 1 }
    ];
    state.settings.habitsViewAll=false;
    els.habitDate.value = today;
    render();
  });
  await page.locator("#completeHabitsToday").click();
  assert.equal(await page.locator("#completeHabitsToday").innerText(), "Undo daily completion");
  assert(await page.locator("#completeHabitsToday").isEnabled());
  assert.equal(await page.locator(".habit-card.done").count(), 0,"completed weekday habits leave the due list");
  assert.deepEqual(await page.evaluate(() => {
    return state.habits.map((habit) => habit.completedDates);
  }), await page.evaluate(() => [["2026-01-01", todayKey()], [todayKey()], []]), "only due habits complete, without duplicates");
  assert(await page.evaluate(() => habitStreak(state.habits[0]) >= 1), "bulk completion updates streaks");
  await page.reload();
  assert.equal(await page.locator("#completeHabitsToday").innerText(), "Undo daily completion", "undo survives reload");
  await page.locator("#completeHabitsToday").click();
  assert.deepEqual(await page.evaluate(() => state.habits.map((habit) => habit.completedDates)),
    await page.evaluate(() => [["2026-01-01"], [todayKey()], []]), "undo preserves previously checked habits");
  await page.evaluate(() => { els.habitDate.value = "2024-02-29"; renderHabits(); });
  await page.locator("#habitDateButton").click();
  assert(await page.locator("#habitCalendar").evaluate((el) => el.matches(":popover-open")));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-03-01", "keyboard date selection crosses leap day");
  await page.locator("#habitPreviousDay").click();
  assert.equal(await page.locator("#habitDate").inputValue(), "2024-02-29");
  await page.locator("#habitNextDay").click();
  await page.locator("#habitDateButton").click();
  await page.locator("#habitCalendarHeading").click();
  await page.locator('#habitCalendar [data-calendar-action="previous"]').click();
  await page.getByRole("button", { name: "January 2023", exact: true }).click();
  await page.locator('[data-date="2023-01-02"]').click();
  assert.equal(await page.locator("#habitDate").inputValue(), "2023-01-02");
  await page.evaluate(() => { state.habits[0].days = [0,1,2,3,4,5,6]; renderHabits(); });
  await page.locator("#completeHabitsToday").click();
  assert(await page.evaluate(() => state.habits[0].completedDates.includes("2023-01-02")), "bulk completion works on historical dates");
  await page.locator("#completeHabitsToday").click();
  assert(!await page.evaluate(() => state.habits[0].completedDates.includes("2023-01-02")), "historical completion is reversible");
  await page.locator("#habitDateButton").click();
  await page.keyboard.press("Escape");
  assert(!await page.locator("#habitCalendar").evaluate((el) => el.matches(":popover-open")));
  assert(await page.locator("#habitDateButton").evaluate((el) => el === document.activeElement));
  await page.locator("#habitToday").click();
  assert.equal(await page.locator("#habitDate").inputValue(), await page.evaluate(() => todayKey()));
  await page.evaluate(() => { els.habitDate.value = todayKey(); renderHabits(); });
  await page.screenshot({ path: path.join(artifacts, "habits-complete-all.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.locator("#habitDateButton").click();
  const habitPopup = await page.locator("#habitCalendar").boundingBox();
  assert(habitPopup.x >= 0 && habitPopup.x + habitPopup.width <= 390 && habitPopup.y + habitPopup.height <= 844, "habit calendar fits mobile");
  await page.screenshot({ path: path.join(artifacts, "habits-complete-all-mobile.png") });
  await page.locator('#habitCalendar [data-calendar-action="close"]').click();
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.evaluate(() => { state.habits = []; renderHabits(); });
  assert(await page.locator("#completeHabitsToday").isHidden(), "no empty completion action");
  await page.evaluate((habits) => { state.habits = habits; saveState(); render(); }, originalHabits);
  await page.locator("#habitInput").fill("Test habit");
  await page.locator("#habitForm button[type=submit]").click();
  await page.locator('.habit-card').filter({ hasText: "Test habit" }).locator('[data-action="toggle"]').click();
  assert.equal(await page.locator('.habit-card').filter({hasText:"Test habit"}).count(),0);
  await page.evaluate(()=>setHabitViewAll(true));
  const removeHabit = page.getByRole("button", { name: "Delete habit: Test habit", exact: true });
  const beforeDelete = await page.evaluate(() => JSON.stringify(state.habits));
  await removeHabit.click();
  assert.match(await page.locator("#habitDeleteCopy").innerText(), /1 checked-off day/);
  assert(await page.locator("#cancelHabitDelete").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  assert(await page.locator("#habitDeleteDialog").isHidden());
  assert.equal(await page.evaluate(() => JSON.stringify(state.habits)), beforeDelete);
  await removeHabit.click();
  await page.keyboard.press("Escape");
  assert(await page.locator("#habitDeleteDialog").isHidden());
  await page.locator("#studioLauncher").click();
  await page.locator("[data-studio-tab=settings]").click();
  await page.locator("#habitDeleteNameRequired").check();
  await page.reload();
  await removeHabit.click();
  await page.locator("#habitDeleteName").fill("Wrong name");
  assert(await page.locator("#confirmHabitDelete").isDisabled());
  await page.locator("#habitDeleteName").fill("Test habit");
  await page.locator("#confirmHabitDelete").click();
  await page.reload();
  assert.equal(await removeHabit.count(), 0);
  assert.deepEqual(await page.evaluate(() => state.habits), originalHabits, "only the confirmed habit and its history are removed");
  const editingFixture = await page.evaluate(() => {
    const now = new Date(todayKey() + "T12:00:00");
    const dates = [2,1,0].map(offset => { const day = new Date(now); day.setDate(day.getDate() - offset); return dateKey(day); });
    const habit = {id:"edit-test",name:"Read daily",days:[0,1,2,3,4,5,6],completedDates:dates,createdAt:1,order:77};
    state.habits.push(habit); saveState(); render();
    return structuredClone(habit);
  });
  await page.getByRole("button",{name:"Edit habit: Read daily",exact:true}).click();
  await page.locator("#habitEditName").fill("Read ten pages");
  await page.locator("#habitEditForm [type=submit]").click();
  assert.deepEqual(await page.evaluate(() => state.habits.find(h => h.id === "edit-test")), {...editingFixture,name:"Read ten pages"}, "rename preserves record and dates");
  await page.getByRole("button",{name:"Edit habit: Read ten pages",exact:true}).click();
  await page.locator("#habitEditName").fill("Discard this");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => state.habits.find(h=>h.id==="edit-test").name), "Read ten pages");
  await page.getByRole("button",{name:"Edit habit: Read ten pages",exact:true}).click();
  for (let day=0;day<7;day++) await page.locator('#habitEditDays [data-day="'+day+'"]').click();
  await page.locator("#habitEditForm [type=submit]").click();
  assert.match(await page.locator("#habitEditError").innerText(), /at least one/);
  const nextWeekday = await page.evaluate(() => (new Date().getDay()+1)%7);
  await page.locator('#habitEditDays [data-day="'+nextWeekday+'"]').click();
  await page.locator("#habitEditForm [type=submit]").click();
  await page.reload();
  assert.deepEqual(await page.evaluate(() => {
    const h = state.habits.find(h=>h.id==="edit-test");
    return {completedDates:h.completedDates,current:habitStreak(h),best:bestHabitStreak(h),days:h.days,order:h.order,createdAt:h.createdAt,id:h.id};
  }), {completedDates:editingFixture.completedDates,current:3,best:3,days:[nextWeekday],order:77,createdAt:1,id:"edit-test"}, "schedule edit preserves current and best streak across reload");
  assert(await page.evaluate(() => {
    const h=state.habits.find(h=>h.id==="edit-test"), tomorrow=new Date(todayKey()+"T12:00:00");
    tomorrow.setDate(tomorrow.getDate()+1);
    const yesterday=new Date(todayKey()+"T12:00:00"); yesterday.setDate(yesterday.getDate()-1);
    return !isHabitScheduled(h,todayKey()) && isHabitScheduled(h,dateKey(tomorrow)) && isHabitScheduled(h,dateKey(yesterday));
  }), "repeat changes apply today without rewriting yesterday");
  await page.locator("#studioLauncher").click();
  await page.locator('[data-studio-tab="settings"]').click();
  await page.locator("#workspaceHabits").click();
  await page.locator(".atlas-select:has(#habitEditSelect) .atlas-select-trigger").click();
  await page.getByRole("option",{name:"Read ten pages",exact:true}).click();
  assert.equal(await page.locator("#habitEditName").inputValue(),"Read ten pages");
  await page.screenshot({path:path.join(artifacts,"habit-edit.png")});
  await page.setViewportSize({width:390,height:844});
  const editBox=await page.locator("#habitEditDialog").boundingBox();
  assert(editBox.x>=0 && editBox.x+editBox.width<=390,"habit edit fits phone");
  await page.screenshot({path:path.join(artifacts,"habit-edit-mobile.png")});
  await page.locator("#habitEditCancel").click();
  await page.locator("#studioLauncher").click();
  await page.setViewportSize({width:1440,height:960});

  await page.locator('.app-nav [data-app-view="life"]').click();
  await page.locator('#subjectTabs [data-view="homework"]').click();
  await page.locator("#taskInput").fill("First step");
  await page.locator("#taskForm button[type=submit]").click();
  await page.locator("#taskInput").fill("Second step");
  await page.locator("#taskForm button[type=submit]").click();
  const taskA = await page.locator("#taskList > .task-item").nth(0).boundingBox();
  const taskB = await page.locator("#taskList > .task-item").nth(1).boundingBox();
  const taskOrder = await page.locator("#taskList > .task-item").evaluateAll((rows) => rows.map((row) => row.dataset.taskId));
  await page.mouse.move(taskA.x + 90, taskA.y + 22);
  await page.mouse.down();
  await page.mouse.move(taskB.x + 90, taskB.y + 22, { steps: 10 });
  await page.mouse.up();
  assert.deepEqual(await page.locator("#taskList > .task-item").evaluateAll((rows) => rows.map((row) => row.dataset.taskId)), taskOrder.reverse());
  assert.equal(await page.locator(".task-item.expanded").count(), 0, "drag does not open task details");

  await page.evaluate(() => {
    const make = (id, parentId, title) => ({ id, parentId, title, notes: "A small next step", createdAt: 1 });
    state.topics = [make("root", null, "Life"), make("a", "root", "Academics"), make("b", "root", "Creative"), make("c", "root", "Wellbeing"),
      make("a1", "a", "Biology"), make("a2", "a", "French"), make("b1", "b", "Photography"), make("b2", "b", "Writing"),
      make("c1", "c", "Movement"), make("c2", "c", "Rest")];
    state.selectedTopicId = "root"; state.appView = "map"; render();
  });
  await page.waitForFunction(() => document.querySelectorAll(".map-node").length === 10);
  await page.waitForTimeout(100);
  assert.equal(await page.locator("#mapViewport").evaluate((el) => getComputedStyle(el).overflow), "hidden");
  const initial = await page.locator(".map-layer").getAttribute("transform");
  await page.locator("#mapZoomIn").click();
  await page.waitForTimeout(100);
  assert.notEqual(await page.locator(".map-layer").getAttribute("transform"), initial);
  await page.locator("#mapFit").click();
  await page.locator("[data-map-orientation=vertical]").click();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(artifacts, "map-vertical.png") });
  await page.locator("[data-map-orientation=horizontal]").click();
  await page.waitForTimeout(100);
  const node = await page.locator('.map-node[aria-label="Open Biology"]').boundingBox();
  await page.mouse.move(node.x + node.width / 2, node.y + node.height / 2);
  await page.mouse.down();
  await page.mouse.move(node.x + node.width / 2 + 35, node.y + node.height / 2 + 55, { steps: 10 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => state.appView), "map", "node drag does not open area");
  assert(await page.evaluate(() => !!state.mapPositions.horizontal.a1));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator("#mapReset").click();
  await page.waitForTimeout(350);
  const liveNode = await page.locator('.map-node[aria-label="Open Biology"]').boundingBox();
  await page.mouse.move(liveNode.x + liveNode.width / 2, liveNode.y + liveNode.height / 2);
  await page.mouse.down();
  await page.mouse.move(liveNode.x + liveNode.width / 2 + 75, liveNode.y + liveNode.height / 2 + 35, { steps: 10 });
  const held = await page.locator('.map-node[aria-label="Open Biology"]').getAttribute("transform");
  await page.mouse.up();
  await page.waitForTimeout(900);
  const settled = await page.locator('.map-node[aria-label="Open Biology"]').getAttribute("transform");
  assert.notEqual(held, settled, "physics settles after release");
  assert(!settled.includes("NaN"), "physics has finite positions");
  await page.screenshot({ path: path.join(artifacts, "map-horizontal.png") });

  await page.evaluate(() => { state.appView = "life"; state.collapsedTopicIds = []; render(); });
  const treeA = await page.locator('.tree-item[data-topic-id="a1"] > .tree-row').boundingBox();
  const treeB = await page.locator('.tree-item[data-topic-id="a2"] > .tree-row').boundingBox();
  await page.mouse.move(treeA.x + 55, treeA.y + 16);
  await page.mouse.down();
  await page.mouse.move(treeB.x + 55, treeB.y + treeB.height - 1, { steps: 10 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => childrenOf("a").map((topic) => topic.id)), ["a2", "a1"], "nested sidebar reorder");
  await page.evaluate(() => { document.querySelector(".sidebar-scroll").scrollTop = 10000; });
  const scrollBounds = await page.locator(".sidebar-scroll").boundingBox();
  const launcherBounds = await page.locator("#studioLauncher").boundingBox();
  assert(scrollBounds.y + scrollBounds.height <= launcherBounds.y, "Workspace has reserved space, not overlaying navigation");
  assert(launcherBounds.y + launcherBounds.height <= 960, "Workspace remains inside viewport");
  await page.screenshot({ path: path.join(artifacts, "area-tabs.png") });
  await page.evaluate(() => { state.appView = "map"; render(); });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "mobile page has no horizontal overflow");
  assert(await page.locator("#mapViewport").evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1), "entire map fits mobile height");
  await page.screenshot({ path: path.join(artifacts, "map-mobile.png") });
  await page.reload();
  assert.deepEqual(await page.locator("#subjectTabs button").allTextContents(), ["Notes", "Tasks", "Areas"], "tab order survives reload");
  assert.equal(await page.locator("#workspaceMobileSlot #studioLauncher").count(), 1);
  await page.locator("#studioLauncher").click();
  await page.locator("[data-studio-tab=settings]").click();
  await page.locator(".atlas-select:has(#appThemeSelect) .atlas-select-trigger").click();
  await page.waitForSelector("#atlas-select-menu");
  const popup = await page.locator("#atlas-select-menu").boundingBox();
  assert(popup.x >= 0 && popup.x + popup.width <= 390, "mobile menu stays within viewport");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator('[data-studio-pane="settings"] #workspaceJournal').count(), 0, "Settings contains no journal navigation");
  await page.locator('[data-studio-tab="focus"]').click();
  assert(await page.locator('[data-studio-pane="focus"] #workspaceJournal').isVisible());
  await page.locator("#workspaceJournal").click();
  assert(await page.locator("#journalView").isVisible(), "Focus shortcut opens Journal");
  await page.locator("#journalBody").fill("A good rehearsal.");
  await page.locator("#journalBedButton").click();
  await page.locator('#journalTimeWheel [data-time-part="minute"] [data-value="30"][data-cycle="1"]').click();
  await page.keyboard.press("Escape");
  await page.locator("#journalWakeButton").click();
  await page.locator('#journalTimeWheel [data-time-part="hour"] [data-value="6"]').click();
  await page.locator('#journalTimeWheel [data-time-part="minute"] [data-value="30"][data-cycle="1"]').click();
  await page.keyboard.press("Escape");
  await page.locator("#journalPreviousDay").click();
  assert.equal(await page.locator("#journalBody").inputValue(), "");
  await page.locator("#journalToday").click();
  assert.equal(await page.locator("#journalBody").inputValue(), "A good rehearsal.");
  await page.locator("#journalTrends").click();
  assert.match(await page.locator("#sleepTrendStats").innerText(), /8h/);
  await page.locator("#sleepTrendClose").click();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "journal fits mobile");
  await page.screenshot({ path: path.join(artifacts, "journal-mobile.png") });
  await page.reload();
  await page.locator('[data-schedule-view="journal"]').click();
  assert.equal(await page.locator("#journalBody").inputValue(), "A good rehearsal.");
  await page.setViewportSize({ width: 1280, height: 920 });
  await page.locator('[data-schedule-view="week"]').click();
  await page.locator('[data-schedule-day="1"]').click();
  await page.locator("#sleepApplyDays").selectOption("all", {force:true});
  await page.locator("#sleepRoutineForm [type=submit]").click();
  await page.locator('[data-schedule-day="6"]').click();
  await page.locator("#sleepApplyDays").selectOption("weekend", {force:true});
  await page.locator("#wakeTime").fill("09:00");
  await page.locator("#sleepRoutineForm [type=submit]").click();
  await page.locator('[data-schedule-day="1"]').click();
  assert.equal(await page.locator("#wakeTime").inputValue(), "07:00");
  await page.locator('[data-schedule-day="0"]').click();
  assert.equal(await page.locator("#wakeTime").inputValue(), "09:00");
  assert.equal(await page.evaluate(() => state.sleepLogs.length), 0, "planned sleep does not create actual sleep logs");
  const lane = page.locator("#idealTimeLane");
  await lane.scrollIntoViewIfNeeded();
  const box = await lane.boundingBox();
  await page.mouse.move(box.x + 80, box.y + 170);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 65, {steps:8});
  await page.mouse.up();
  assert(await page.locator("#blockDialog").isVisible(), "drag upward opens a range editor");
  const categorySize = await page.locator("#blockDialog .atlas-select-trigger").boundingBox();
  const nameSize = await page.locator("#timeBlockName").boundingBox();
  assert(Math.abs(categorySize.height - nameSize.height) < 2, "category control matches text field height");
  await page.screenshot({path:path.join(artifacts,"schedule-block-editor.png")});
  assert((await page.locator("#timeBlockStart").inputValue()) < (await page.locator("#timeBlockEnd").inputValue()));
  await page.locator("#timeBlockName").fill("Rehearsal");
  await page.locator("#blockDialog .atlas-select-trigger").click();
  await page.getByRole("option", {name:"Personal",exact:true}).click();
  await page.locator("#timeBlockSave").click();
  assert.equal(await page.locator("#idealTimeLane .time-block").count(), 1);
  await page.locator("#newScheduleBlock").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#idealTimeLane .time-block").count(), 1, "cancel does not add a block");
  await page.locator("#studioLauncher").click();
  await page.locator('[data-studio-tab="permissions"]').click();
  await page.locator("#jrStart").fill("2026-10-05");
  await page.locator("#jrTime").fill("20:30");
  await page.locator("#jrEnd").fill("2026-12-31");
  await page.locator("#jrInterval").fill("2");
  await page.locator("#jrFrequency").selectOption("week",{force:true});
  await page.evaluate(() => { document.querySelectorAll("#jrDays button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.day === "1"))); });
  await page.locator("#journalReminderForm [type=submit]").click();
  assert.deepEqual(await page.evaluate(() => ["2026-10-05","2026-10-12","2026-10-19","2027-01-11"].map(day => reminderMatches(state.settings.journalReminder, day))), [true,false,true,false]);
  const downloaded = page.waitForEvent("download");
  await page.locator("#jrExport").click();
  const ics = fs.readFileSync(await (await downloaded).path(), "utf8");
  assert(ics.includes("FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=MO;UNTIL=") && ics.includes("BEGIN:VALARM") && !ics.includes("A good rehearsal."));
  assert.deepEqual(await page.evaluate(async () => {
    const notices = [];
    window.Notification = class { static permission = "granted"; constructor(title, options) { notices.push(title); } };
    const r = state.settings.journalReminder;
    r.enabled = true; r.time = "20:30";
    await checkJournalReminder(new Date("2026-10-12T20:30:01"));
    await checkJournalReminder(new Date("2026-10-19T20:29:59"));
    await checkJournalReminder(new Date("2026-10-19T20:30:01"));
    await checkJournalReminder(new Date("2026-10-19T20:30:31"));
    return notices;
  }), ["Life Atlas Journal"], "reminder fires once at the scheduled time");
  await page.locator("#journalReminderDismiss").click();
  assert.deepEqual(await page.evaluate(async () => {
    const notices=[];
    window.Notification=class { static permission="granted"; constructor(title){notices.push(title);} };
    const r=state.settings.journalReminder;
    r.catchUp=true; r.inApp=true;
    await checkJournalReminder(new Date("2026-11-02T20:45:00"));
    await checkJournalReminder(new Date("2026-11-02T21:00:00"));
    r.catchUp=false;
    await checkJournalReminder(new Date("2026-11-16T20:45:00"));
    const key=STORAGE_KEY+"-journal-delivered", before=localStorage.getItem(key);
    await testJournalReminder();
    return {count:notices.length,markerUnchanged:before===localStorage.getItem(key),popup:!document.querySelector("#journalReminderPopup").hidden};
  }),{count:2,markerUnchanged:true,popup:true},"late reminders catch up once and tests do not consume a scheduled reminder");
  await page.locator("#journalReminderDismiss").click();
  await page.evaluate(()=> { window.Notification=class {static permission="denied";}; });
  await page.locator("#jrEnabled").check();
  await page.locator("#jrCatchUp").check();
  await page.locator("#journalReminderForm [type=submit]").click();
  assert(await page.evaluate(()=>state.settings.journalReminder.enabled),"denied desktop permission does not silently disable the schedule");
  await page.evaluate(async()=>{
    const r=state.settings.journalReminder; r.catchUp=true; r.inApp=true;
    await checkJournalReminder(new Date("2026-11-30T20:45:00"));
  });
  assert(await page.locator("#journalReminderPopup").isVisible(),"in-app reminder works without desktop permission");
  const windowsDownload=page.waitForEvent("download");
  await page.locator("#jrOpenTarget").selectOption("laptop",{force:true});
  await page.locator("#journalReminderForm [type=submit]").click();
  await page.locator(".reminder-help summary").click();
  await page.locator("#jrWindowsExport").click();
  const windowsConfig=JSON.parse(fs.readFileSync(await (await windowsDownload).path(),"utf8"));
  assert.equal(windowsConfig.app,"Life Atlas");
  assert.equal(windowsConfig.reminder.openTarget,"laptop");
  assert(windowsConfig.url.endsWith("#journal-night"));
  assert(!("journalEntries" in windowsConfig),"Windows export contains only schedule and launch URL");
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(artifacts,"journal-reminder-mobile.png")});
  assert(await page.evaluate(()=>{const r=document.querySelector("#journalReminderPopup").getBoundingClientRect(); return r.left>=0&&r.right<=innerWidth;}));
  await page.locator("#journalReminderOpen").click();
  assert(await page.locator("#journalView").isVisible(),"reminder opens journal");
  await page.reload();
  await page.evaluate(()=>{toggleStudioDrawer(true);setStudioTab("permissions");});
  assert.equal(await page.locator("#jrOpenTarget").inputValue(),"laptop","notification destination persists");
  await page.locator("#jrOpenTarget").selectOption("website",{force:true});
  const websiteDownload=page.waitForEvent("download");
  await page.locator(".reminder-help summary").click();
  await page.locator("#jrWindowsExport").click();
  const websiteConfig=JSON.parse(fs.readFileSync(await (await websiteDownload).path(),"utf8"));
  assert.equal(websiteConfig.reminder.openTarget,"website");
  assert.equal(websiteConfig.url,"https://lifeatlas.uk/#journal-night","local preview can export a website destination");
  await page.evaluate(()=>toggleStudioDrawer(false));
  await page.setViewportSize({width:1440,height:960});
  await page.evaluate(() => { openAppView("habits"); state.habits = []; state.habitBulkCompletions={}; state.habitBulkEventIds={}; setHabitViewAll(false); });
  await page.locator("#habitNewMode").selectOption("interval",{force:true});
  await page.locator("#habitNewEvery").fill("2");
  await page.locator("#habitNewUnit").selectOption("hour",{force:true});
  await page.locator("#habitInput").fill("Water plants");
  await page.locator("#habitForm [type=submit]").click();
  assert.equal(await page.locator(".habit-card").count(),1);
  await page.locator(".habit-card [data-action=toggle]").click();
  assert.equal(await page.locator(".habit-card").count(),0,"interval habit disappears after completion");
  const intervalId=await page.evaluate(()=>state.habits[0].id);
  await page.reload();
  assert.equal(await page.locator(".habit-card").count(),0,"completed interval stays hidden on reload");
  await page.locator("#habitViewAll").click();
  assert.match(await page.locator(".habit-card").innerText(), /Returns/);
  await page.locator(".habit-card [data-action=toggle]").click();
  assert.equal(await page.evaluate(()=>state.habits[0].completionEvents.length),0,"undo removes the precise timestamp");
  await page.locator("#habitViewAll").click();
  assert.equal(await page.locator(".habit-card").count(),1,"undo makes it due again");
  assert(await page.locator("#completeHabitsToday").isDisabled(), "hourly habits are excluded from daily bulk completion");
  await page.locator(".habit-card [data-action=toggle]").click();
  assert.equal(await page.locator(".habit-card").count(),0,"individual completion fills the current interval");
  await page.locator("#habitViewAll").click();
  await page.locator(".habit-card [data-action=toggle]").click();
  await page.locator("#habitViewAll").click();
  assert.equal(await page.locator(".habit-card").count(),1,"individual undo restores due habit");
  await page.locator(".habit-card [data-action=toggle]").click();
  await page.evaluate(()=>{
    const h=state.habits[0], e=h.completionEvents[0];
    h.createdAt=Date.now()-4*3600000;
    e.at=Date.now()-3*3600000; e.date=dateKey(new Date(e.at));
    h.completedDates=[e.date]; saveState();
    window.dispatchEvent(new Event("focus"));
  });
  assert.equal(await page.locator(".habit-card").count(),1,"expired delay reappears automatically on focus");
  await page.locator(".habit-card [data-action=toggle]").click();
  assert.equal(await page.evaluate(()=>state.habits[0].completionEvents.length),2,"multiple same-day cycles retain separate history");
  await page.locator("#habitViewAll").click();
  await page.locator(".habit-card [data-action=edit]").click();
  await page.locator("#habitEditName").fill("Water indoor plants");
  await page.locator("#habitEditEvery").fill("3");
  await page.locator("#habitEditUnit").selectOption("day",{force:true});
  await page.locator("#habitEditForm [type=submit]").click();
  assert.equal(await page.evaluate(()=>state.habits[0].id),intervalId);
  assert.equal(await page.evaluate(()=>state.habits[0].completionEvents.length),2);
  assert.equal(await page.evaluate(()=>habitRule(state.habits[0],todayKey()).unit),"day","interval edit applies immediately");
  assert.equal(await page.evaluate(()=>{
    const date=new Date(todayKey()+"T12:00");date.setDate(date.getDate()+1);
    return habitRule(state.habits[0],dateKey(date)).unit;
  }),"day","interval edit remains in effect tomorrow");
  await page.evaluate(()=>{
    const d=new Date().getDay();
    state.habits.push({id:"off-day",name:"Weekend activity",days:[(d+1)%7],completedDates:[],createdAt:1,order:1},
      {id:"on-day",name:"Practice",days:[d],time:"09:30",completedDates:[],createdAt:1,order:2});
    setHabitViewAll(false);
  });
  assert.equal(await page.locator('[data-habit-id="off-day"]').count(),0);
  assert.equal(await page.locator('[data-habit-id="on-day"]').count(),1);
  await page.locator('[data-habit-id="on-day"] [data-action=edit]').click();
  await page.locator("#habitEditTime").fill("10:45");
  await page.locator("#habitEditForm [type=submit]").click();
  assert.equal(await page.evaluate(()=>state.habits.find(h=>h.id==="on-day").time),"10:45");
  await page.locator("#studioLauncher").click();
  await page.locator('[data-studio-tab="settings"]').click();
  await page.locator("#workspaceHabitViewAll").check();
  await page.locator("#studioLauncher").click();
  assert.equal(await page.locator(".habit-card").count(),3,"Workspace can reveal all habits");
  await page.reload();
  assert.equal(await page.locator(".habit-card").count(),3,"view preference persists");
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"habit controls fit phone");
  await page.locator("#habitForm").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({path:path.join(artifacts,"habit-types-mobile.png")});
  const roundTrips = await page.evaluate(() => {
    const key=todayKey(), now=Date.now(), test={id:"timed-batch",mode:"interval",every:1,unit:"hour",days:[0,1,2,3,4,5,6],createdAt:now-10*3600000,completedDates:[]};
    const saved={habits:state.habits,batches:state.habitBulkCompletions,events:state.habitBulkEventIds};
    try {
      state.habits=[test]; state.habitBulkCompletions={}; state.habitBulkEventIds={};
      els.habitDate.value=key;
      recordHabitCompletion(test,key);
      const first=test.completionEvents[0];
      first.at=now-2*3600000; first.date=dateKey(new Date(first.at)); test.completedDates=[first.date];
      const latest=recordHabitCompletion(test,key);
      const two=test.completionEvents.length;
      removeHabitCompletion(test,key,latest);
      const one=test.completionEvents.length;
      const due=intervalHabitStatus(test,key,now);
      return {two,one,original:test.completionEvents[0].id===first.id,ready:due.ready};
    } finally { state.habits=saved.habits; state.habitBulkCompletions=saved.batches; state.habitBulkEventIds=saved.events; saveState(); render(); }
  });
  assert.deepEqual(roundTrips,{two:2,one:1,original:true,ready:true},"new interval batch and undo retain earlier completions");
  const fixedIntervals = await page.evaluate(() => {
    const at = value => new Date(value).getTime();
    const base = {id:"fixed",mode:"interval",every:6,unit:"hour",days:[0,1,2,3,4,5,6],
      createdAt:at("2026-11-01T09:00:00"),completedDates:[],completionEvents:[]};
    const status = (habit, time) => intervalHabitStatus(habit,dateKey(new Date(time)),at(time));
    const complete = (habit,time,id) => {
      const date=dateKey(new Date(time));
      habit.completionEvents.push({id,date,at:at(time)});
      if(!habit.completedDates.includes(date)) habit.completedDates.push(date);
    };
    complete(base,"2026-11-01T14:50:00","first");
    const lateNext=status(base,"2026-11-01T14:59:59");
    const firstBoundary=status(base,"2026-11-01T15:00:00");
    complete(base,"2026-11-01T15:15:00","second");
    const secondNext=status(base,"2026-11-01T20:59:59");
    const secondBoundary=status(base,"2026-11-01T21:00:00");
    const skipped=status(base,"2026-11-03T10:00:00");
    const weekly={...base,every:1,unit:"week",completedDates:[],completionEvents:[]};
    complete(weekly,"2026-11-02T12:00:00","week");
    const week=status(weekly,"2026-11-03T12:00:00");
    removeHabitCompletion(weekly,"2026-11-03");
    const past={...base,every:1,unit:"hour",completedDates:[],completionEvents:[]};
    recordHabitCompletion(past,"2026-11-02");
    const pastDone=intervalHabitStatus(past,"2026-11-02",at("2026-11-04T12:00:00")).done;
    return {
      lateNext:lateNext.dueAt===at("2026-11-01T15:00:00")&&!lateNext.ready,
      firstBoundary:firstBoundary.ready,
      secondNext:secondNext.dueAt===at("2026-11-01T21:00:00")&&!secondNext.ready,
      secondBoundary:secondBoundary.ready,
      skipped:skipped.ready&&skipped.cycleStart===at("2026-11-03T09:00:00")&&base.completionEvents.length===2,
      weekly:week.done&&!week.ready&&week.dueAt===at("2026-11-08T09:00:00"),
      undo:weekly.completionEvents.length===0&&weekly.completedDates.length===0,
      pastDone
    };
  });
  assert.deepEqual(fixedIntervals,{lateNext:true,firstBoundary:true,secondNext:true,secondBoundary:true,skipped:true,weekly:true,undo:true,pastDone:true},
    "fixed cadence never shifts after late completion, handles skipped windows, long intervals, undo and backfill");
  const clockStart = await page.evaluate(() => new Date(todayKey()+"T09:00:00").getTime());
  await page.clock.install({time:new Date(clockStart-1000)});
  await page.clock.pauseAt(new Date(clockStart));
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.evaluate((now) => {
    state.habits=[{id:"instant",name:"Immediate habit",mode:"interval",every:1,unit:"minute",days:[0,1,2,3,4,5,6],createdAt:now,completedDates:[],order:1}];
    state.habitBulkCompletions={}; state.habitBulkEventIds={};
    state.settings.gentleMotion=true; state.settings.habitsViewAll=false;
    els.habitDate.value=todayKey(); render();
  },clockStart);
  await page.locator('[data-habit-id="instant"] [data-action="toggle"]').click();
  assert.equal(await page.locator('[data-habit-id="instant"]').count(),0,"completed habit removed from live list immediately");
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem(STORAGE_KEY)).habits[0].completionEvents.length),1,"saved before exit animation ends");
  assert(await page.evaluate(()=>[...document.querySelectorAll(".habit-exit-ghost")].every(el=>el.inert&&el.getAttribute("aria-hidden")==="true")),"exit visuals cannot be clicked");
  await page.clock.runFor(59980);
  assert.equal(await page.locator('[data-habit-id="instant"]').count(),0);
  await page.clock.runFor(30);
  assert.equal(await page.locator('[data-habit-id="instant"]').count(),1,"habit returns at its repeat boundary without refresh or polling delay");
  await page.locator('[data-habit-id="instant"] [data-action="edit"]').click();
  await page.locator("#habitEditMode").selectOption("weekdays",{force:true});
  const thisWeekday = await page.evaluate(()=>new Date().getDay());
  await page.locator('#habitEditDays [data-day="'+thisWeekday+'"]').click();
  await page.locator("#habitEditForm [type=submit]").click();
  assert.equal(await page.locator('[data-habit-id="instant"]').count(),0,"off-day edit hides habit as soon as Save is pressed");
  await page.evaluate(()=>{
    state.habits=[{id:"daily-instant",name:"Daily instant",days:[0,1,2,3,4,5,6],createdAt:Date.now()-3600000,completedDates:[],order:1}];
    state.settings.gentleMotion=false; saveState(); render();
  });
  await page.locator('[data-habit-id="daily-instant"] [data-action="toggle"]').click();
  assert.equal(await page.locator('[data-habit-id="daily-instant"]').count(),0,"weekday habit disappears immediately");
  await page.evaluate(()=>openHabitEditor("daily-instant"));
  await page.locator("#habitEditMode").selectOption("interval",{force:true});
  await page.locator("#habitEditEvery").fill("1");
  await page.locator("#habitEditUnit").selectOption("day",{force:true});
  await page.locator("#habitEditForm [type=submit]").click();
  assert.equal(await page.locator('[data-habit-id="daily-instant"]').count(),0,"already completed habit hides immediately when changed to an interval");
  assert.equal(await page.evaluate(()=>state.habits[0].completedDates.length),1,"conversion keeps the existing completion");
  await page.evaluate(() => { setHabitViewAll(true); });
  await page.locator('[data-habit-id="daily-instant"] [data-action="edit"]').click();
  await page.locator("#habitEditCadence").selectOption("days",{force:true});
  assert(await page.locator("#habitEditDays").isVisible(),"weekday choices available for returning habits");
  assert(!(await page.locator("#habitEditDelay").isVisible()),"duration hidden for selected-day returns");
  for (const day of [0,2,4,6]) await page.locator('#habitEditDays [data-day="'+day+'"]').click();
  await page.locator("#habitEditForm [type=submit]").click();
  assert.deepEqual(await page.evaluate(()=>habitRule(state.habits[0]).days),[1,3,5]);
  await page.reload();
  assert.equal(await page.evaluate(()=>habitRule(state.habits[0]).cadence),"days","selected-day timing survives reload");
  await page.evaluate(()=>{ document.querySelector("#workspaceHabits").click(); });
  assert.equal(await page.locator("#habitEditCadence").inputValue(),"days","Workspace exposes the saved cadence");
  await page.locator("#habitEditCancel").click();
  const weekdayReturns = await page.evaluate(() => {
    const at = value => new Date(value).getTime();
    const h = {mode:"interval",cadence:"days",days:[1,3,5],every:1,unit:"day",
      createdAt:at("2026-11-01T09:00:00"),completedDates:[],completionEvents:[]};
    const status = value => intervalHabitStatus(h,value.slice(0,10),at(value));
    const monday = status("2026-11-02T00:00:00").ready;
    h.completionEvents.push({id:"mon",date:"2026-11-02",at:at("2026-11-02T21:00:00")});
    h.completedDates.push("2026-11-02");
    const done = status("2026-11-02T21:00:01");
    const offDay = status("2026-11-03T12:00:00");
    const wednesday = status("2026-11-04T00:00:00");
    h.completionEvents.push({id:"fri",date:"2026-11-06",at:at("2026-11-06T08:00:00")});
    const friday = status("2026-11-06T09:00:00");
    removeHabitCompletion(h,"2026-11-02","mon");
    return {monday,hidden:!done.ready,wedDue:done.dueAt===at("2026-11-04T00:00:00"),
      offDay:!offDay.ready&&!offDay.done,wed:wednesday.ready,
      nextWeek:friday.dueAt===at("2026-11-09T00:00:00"),
      undo:status("2026-11-02T22:00:00").ready,
      missed:isHabitMissedOnDate(h,"2026-11-04"),offMissed:isHabitMissedOnDate(h,"2026-11-03")};
  });
  assert.deepEqual(weekdayReturns,{monday:true,hidden:true,wedDue:true,offDay:true,wed:true,nextWeek:true,undo:true,missed:true,offMissed:false},
    "selected-day habits start at midnight, skip off days, return after weekends, and preserve backfill semantics");
  await page.evaluate(()=> {
    state.habits=[]; state.settings.habitsViewAll=false;
    els.habitDate.value=todayKey(); render();
  });
  await page.locator("#habitNewMode").selectOption("interval",{force:true});
  await page.locator("#habitNewCadence").selectOption("days",{force:true});
  assert(await page.locator("#habitRepeatDays").isVisible());
  await page.locator("#habitInput").fill("Weekday returns");
  for (const day of [0,2,4,6]) await page.locator('[data-habit-day="'+day+'"]').click();
  await page.locator("#habitForm [type=submit]").click();
  assert.equal(await page.evaluate(()=>habitRule(state.habits[0]).cadence),"days");
  assert.deepEqual(await page.evaluate(()=>state.habits[0].days),[1,3,5]);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{ setHabitViewAll(true); openHabitEditor(state.habits[0].id); });
  await page.screenshot({path:path.join(artifacts,"habit-selected-days-mobile.png")});
  assert(await page.evaluate(()=> {
    const r=document.querySelector("#habitEditDays").getBoundingClientRect();
    return r.left>=0 && r.right<=innerWidth;
  }),"weekday editor fits mobile");
  await page.locator("#habitEditCancel").click();
  await page.clock.setSystemTime(new Date("2026-11-10T23:59:59.900"));
  await page.evaluate(()=> {
    state.appView="habits"; state.settings.habitsViewAll=false;
    state.habits=[{id:"midnight",name:"Midnight return",mode:"interval",cadence:"days",days:[1,3,5],
      every:1,unit:"day",createdAt:new Date("2026-11-01T00:00:00").getTime(),completedDates:[],order:1}];
    habitClockDay=todayKey(); habitFollowsToday=true;
    els.habitDate.value=todayKey(); render();
  });
  assert.equal(await page.locator('[data-habit-id="midnight"]').count(),0,"Tuesday stays empty");
  await page.clock.runFor(150);
  assert.equal(await page.locator('[data-habit-id="midnight"]').count(),1,"Wednesday habit returns at midnight without a reload");
  await page.locator('[data-habit-id="midnight"] [data-action="toggle"]').click();
  assert.equal(await page.locator('[data-habit-id="midnight"]').count(),0,"selected-day habit disappears immediately after completion");
  await page.evaluate(()=>{ setHabitViewAll(true); openHabitEditor("midnight"); });
  assert(await page.locator("#habitEditTime").isVisible(),"fixed-interval time field is editable");
  await page.locator("#habitEditTime").fill("07:30");
  await page.locator("#habitEditForm [type=submit]").click();
  assert.equal(await page.evaluate(()=>habitRule(state.habits[0]).time),"07:30");
  assert.equal(await page.evaluate(()=>intervalHabitStatus(state.habits[0],todayKey()).done),true,
    "changing return time preserves today's completed selected-day check-in");
  await page.reload();
  await page.evaluate(()=>{ document.querySelector("#workspaceHabits").click(); });
  assert.equal(await page.locator("#habitEditTime").inputValue(),"07:30","chosen time survives reload and appears in Workspace");
  await page.locator("#habitEditMode").selectOption("interval",{force:true});
  await page.locator("#habitEditCadence").selectOption("duration",{force:true});
  assert(await page.locator("#habitEditTime").isVisible(),"duration intervals also expose the time");
  await page.locator("#habitEditCancel").click();
  await page.evaluate(()=> {
    state.appView="habits"; state.settings.habitsViewAll=false; state.habits=[]; render();
  });
  await page.locator("#habitNewMode").selectOption("interval",{force:true});
  await page.locator("#habitNewCadence").selectOption("days",{force:true});
  assert(await page.locator("#habitNewTime").isVisible(),"new returning habits have a time field");
  await page.locator("#habitNewTime").fill("07:30");
  await page.locator("#habitInput").fill("Morning return");
  await page.locator("#habitForm [type=submit]").click();
  assert.equal(await page.locator(".habit-card").count(),0,"not visible before chosen time");
  await page.clock.setSystemTime(new Date("2026-11-11T07:29:59.900"));
  await page.evaluate(()=>{ renderHabits(); });
  await page.clock.runFor(150);
  assert.equal(await page.locator(".habit-card").count(),1,"habit appears at chosen time without reload");
  await page.locator(".habit-card [data-action=toggle]").click();
  assert.equal(await page.locator(".habit-card").count(),0,"timed habit fades away immediately");
  const chosenTimes = await page.evaluate(()=> {
    const at=value=>new Date(value).getTime();
    const h={mode:"interval",cadence:"days",days:[1,3,5],time:"07:30",every:1,unit:"day",
      createdAt:at("2026-11-01T10:00:00"),completedDates:[],completionEvents:[]};
    const check=(habit,value)=>intervalHabitStatus(habit,value.slice(0,10),at(value));
    const before=check(h,"2026-11-02T07:29:59");
    h.completionEvents.push({id:"morning",date:"2026-11-02",at:at("2026-11-02T08:15:00")});
    const done=check(h,"2026-11-02T08:16:00");
    const hour={...h,cadence:"duration",every:2,unit:"hour",completionEvents:[],
      createdAt:at("2026-11-02T06:00:00")};
    const hourBefore=check(hour,"2026-11-02T07:29:59");
    hour.completionEvents.push({id:"hour",date:"2026-11-02",at:at("2026-11-02T07:35:00")});
    const hourly=check(hour,"2026-11-02T08:00:00");
    const daily={...hour,every:1,unit:"day"};
    const dailyDone=check(daily,"2026-11-02T08:00:00");
    const history={...h,time:"09:00",scheduleHistory:[
      {from:"0001-01-01",mode:"interval",cadence:"days",days:[1,3,5],time:"07:30"},
      {from:"2026-11-04",mode:"interval",cadence:"days",days:[1,3,5],time:"09:00"}]};
    return {before:!before.ready&&before.dueAt===at("2026-11-02T07:30:00"),
      next:done.dueAt===at("2026-11-04T07:30:00"),off:!check(h,"2026-11-03T08:00:00").ready,
      hourlyBefore:!hourBefore.ready,hourly:hourly.dueAt===at("2026-11-02T09:30:00"),
      hourlyReturns:check(hour,"2026-11-02T09:30:00").ready,
      daily:dailyDone.dueAt===at("2026-11-03T07:30:00"),
      oldTime:habitRule(history,"2026-11-02").time,newTime:habitRule(history,"2026-11-04").time};
  });
  assert.deepEqual(chosenTimes,{before:true,next:true,off:true,hourlyBefore:true,hourly:true,hourlyReturns:true,daily:true,oldTime:"07:30",newTime:"09:00"},
    "chosen times control weekday and duration returns without moving historical schedules");
  const alternating = await page.evaluate(()=> {
    const at=value=>new Date(value).getTime();
    const base={mode:"interval",cadence:"duration",startDate:"2026-11-17",time:"07:30",unit:"day",every:2,
      days:[0,1,2,3,4,5,6],createdAt:at("2026-11-17T06:00:00"),completedDates:[],completionEvents:[]};
    const other={...base,startDate:"2026-11-18"};
    const check=(h,value)=>intervalHabitStatus(h,value.slice(0,10),at(value));
    const days=Array.from({length:40},(_,i)=>{
      const d=new Date("2026-11-17T08:00:00"); d.setDate(d.getDate()+i);
      const value=dateKey(d)+"T08:00:00";
      return [check(base,value).ready,check(other,value).ready];
    });
    const h=structuredClone(base);
    for(const key of ["2026-11-17","2026-11-19","2026-11-21"]) {
      h.completedDates.push(key); h.completionEvents.push({id:key,date:key,at:at(key+"T08:00:00")});
    }
    const resting=intervalHabitStreaks(h,at("2026-11-22T20:00:00"));
    const pending=intervalHabitStreaks(h,at("2026-11-23T20:00:00"));
    const missed=intervalHabitStreaks(h,at("2026-11-24T00:00:00"));
    h.completedDates.push("2026-11-23"); h.completionEvents.push({id:"repair",date:"2026-11-23",at:at("2026-11-23T08:00:00")});
    const repaired=intervalHabitStreaks(h,at("2026-11-24T12:00:00"));
    removeHabitCompletion(h,"2026-11-19","2026-11-19");
    const undone=intervalHabitStreaks(h,at("2026-11-24T12:00:00"));
    const hourly={...base,startDate:"2026-11-17",unit:"hour",every:2,completedDates:["2026-11-17"],completionEvents:[
      {id:"h1",date:"2026-11-17",at:at("2026-11-17T07:45:00")},
      {id:"h2",date:"2026-11-17",at:at("2026-11-17T09:45:00")}]};
    return {alternates:days.every((row,i)=>row[0]===(i%2===0)&&row[1]===(i%2===1)),
      before:!check(base,"2026-11-17T07:29:59").ready,resting,pending,missed,repaired,undone,
      hourly:intervalHabitStreaks(hourly,at("2026-11-17T11:00:00")),
      hourlyMissed:intervalHabitStreaks(hourly,at("2026-11-17T13:30:00"))};
  });
  assert.deepEqual(alternating,{alternates:true,before:true,resting:{current:3,best:3},pending:{current:3,best:3},
    missed:{current:0,best:3},repaired:{current:4,best:4},undone:{current:2,best:2},
    hourly:{current:2,best:2},hourlyMissed:{current:0,best:2}},
    "fixed starts alternate across months and streaks count scheduled occurrences, with backfill and undo");
  await page.evaluate(()=>{state.habits=[];state.settings.habitsViewAll=false;openAppView("habits");render();});
  for (const [name,start] of [["Back stretch","2026-11-17"],["Badminton stretch","2026-11-18"]]) {
    await page.locator("#habitNewMode").selectOption("interval",{force:true});
    await page.locator("#habitNewEvery").fill("2");
    await page.locator("#habitNewUnit").selectOption("day",{force:true});
    await page.locator("#habitNewTime").fill("07:30");
    await page.locator("#habitNewStartDateButton").click();
    await page.locator('#habitNewStartCalendar [data-date="'+start+'"]').click();
    await page.locator("#habitInput").fill(name);
    await page.locator("#habitForm [type=submit]").click();
  }
  assert.deepEqual(await page.evaluate(()=>state.habits.map(h=>h.startDate)),["2026-11-17","2026-11-18"]);
  await page.reload();
  await page.evaluate(()=>document.querySelector("#workspaceHabits").click());
  assert.equal(await page.locator("#habitEditStartDate").inputValue(),"2026-11-17","start date is editable in Workspace after reload");
  await page.locator("#habitEditStartDateButton").click();
  await page.locator('#habitEditStartCalendar [data-date="2026-11-19"]').click();
  await page.locator("#habitEditForm [type=submit]").click();
  assert.equal(await page.evaluate(()=>state.habits[0].startDate),"2026-11-19");
  await page.evaluate(()=>{setHabitViewAll(true);openHabitEditor(state.habits[0].id);});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(artifacts,"habit-start-date-mobile.png")});
  assert(await page.evaluate(()=> {
    const r=document.querySelector("#habitEditStartRow").getBoundingClientRect();
    return r.left>=0 && r.right<=innerWidth;
  }),"start-date editor fits mobile");
  await page.locator("#habitEditCancel").click();
  assert(!/check-ins/.test(await page.locator("#habitList").innerText()),"all habit types show streaks instead of check-in counts");
  assert.deepEqual(errors, [], "no app errors");
  await page.clock.resume();
  await page.setViewportSize({width:1280,height:900});
  await page.reload();
  await page.locator('[data-app-view="exams"].app-nav-item').click();
  await page.locator("#examCreator summary").click();
  assert.equal(await page.locator("#examHour option").count(), 24);
  assert.equal(await page.locator("#examMinute option").count(), 12);
  await page.locator(".atlas-select:has(#examHour) button").click();
  await page.getByRole("option", {name:"1 PM", exact:true}).click();
  await page.locator(".atlas-select:has(#examMinute) button").click();
  await page.getByRole("option", {name:"35", exact:true}).click();
  await page.locator("#examName").fill("Time picker check");
  await page.locator("#examForm [type=submit]").click();
  await page.locator("#studioLauncher").click();
  await page.locator('[data-studio-tab="settings"]').click();
  await page.locator("#exam24Hour").check();
  await page.reload();
  assert.equal(await page.locator("#examHour option[value='13']").textContent(), "13");
  assert.match(await page.evaluate(() => state.exams.find(e => e.name === "Time picker check").when), /T13:35$/);
  console.log("PASS: interval habits, weekday filtering, timing edits, precise undo, history, and existing desktop/mobile interactions.");
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  server.close();
});
