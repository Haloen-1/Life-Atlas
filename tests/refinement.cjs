const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

async function check(page) {
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  const at = selector => page.locator(selector);
  const click = selector => at(selector).click();
  const nav = section => click(".app-nav [data-app-view=" + section + "]");
  const view = section => click("[data-schedule-view=" + section + "]");
  const snapshot = name => page.screenshot({path:"test-artifacts/refine-" + name + ".png"});
  const search = async text => {
    await page.keyboard.press("Control+k");
    await at("#atlasQuery").fill(text);
  };
  const wheel = (selector, deltaX, deltaY = 0) => at(selector).evaluate((node, [deltaX, deltaY]) =>
    node.dispatchEvent(new WheelEvent("wheel", {deltaX,deltaY,ctrlKey:!!deltaY,bubbles:true,cancelable:true})), [deltaX,deltaY]);
  const configure = async choices => {
    await click("#studioLauncher");
    await click("[data-studio-tab=settings]");
    for (const [id,value] of Object.entries(choices)) {
      const el = at("#studioDrawer #" + id);
      if (typeof value === "boolean") await el.setChecked(value);
      else await el.selectOption(value, {force:true});
    }
    await click("#studioClose");
    await page.reload();
    for (const [id,value] of Object.entries(choices)) {
      const el = at("#" + id);
      assert.equal(typeof value === "boolean" ? await el.isChecked() : await el.inputValue(), value, id);
    }
  };
  await page.clock.setFixedTime(new Date("2026-12-11T18:07:00+08:00"));
  await page.goto(pathToFileURL(path.resolve(__dirname, "../index.html")).href);
  await page.evaluate(() => {
    state.topics.push({id:"music",title:"Music",parentId:"root",notes:"Sonatas",createdAt:Date.now()});
    state.tasks.push({id:"book",topicId:"music",text:"Reserve a practice room",done:false,createdAt:Date.now()});
    state.exams.push({id:"quiz",name:"Theory quiz",reminderDays:1,topicId:"music",when:"2026-12-12T09:05"});
    state.habits.push({id:"piano",name:"Piano practice",days:[0,1,2,3,4,5,6],completedDates:[],createdAt:Date.now()});
    state.studyPlans.push({id:"concert",name:"Winter concert",start:todayKey(),time:"20:00"});
    state.timeBlocks.push({id:"warmup",name:"Warm up",kind:"ideal",dayOfWeek:new Date().getDay(),
      start:"18:00",end:"18:30",season:state.timeScheduleSeason});
    state.journalEntries = {};
    for (let i = 0; i < 48; i++) {
      const day = dateKey(new Date(2026, 10-i, 10, 12));
      state.journalEntries[day] = {body:i ? "A walk in the park " + i : "Violet horizon",starred:i===0};
    }
    ensureStateShape();
    saveState();
    render();
  });
  await nav("today");
  for (const text of ["Theory quiz","Piano practice","Warm up","Winter concert","Reserve a practice room"]) {
    assert((await at("#todayView").innerText()).includes(text), text);
  }
  await snapshot("today");
  await at("#todayView button").filter({hasText:"Theory quiz"}).click();
  assert(await at("[data-exam-id=quiz]").isVisible());
  await click("#backButton");
  await at("#todayView button").filter({hasText:"Piano practice"}).click();
  assert.equal(await page.evaluate(() => state.habits[0].completionEvents.length), 1);
  await click("#toast button");
  assert.equal(await page.evaluate(() => state.habits[0].completionEvents.length), 0);
  await search("Violet horizon");
  assert.equal(await at("#atlasResults").innerText(),"No matches");
  await page.keyboard.press("Escape");
  await search("Reserve");
  await page.keyboard.press("Enter");
  await click("#pinArea");
  await at("#taskInput").fill("Draft for music");
  await nav("calendar");
  await click("#backButton");
  assert(await at("#taskInput").isVisible(), "Back restores Tasks");
  await page.reload();
  assert.equal(await at("#taskInput").inputValue(), "Draft for music");
  assert.equal(await at("#pinnedAreas button").innerText(), "Music");
  await click(".edit-task");
  await at(".task-inline-edit").fill("Reserve the hall");
  await page.keyboard.press("Enter");
  assert((await at("#taskList .task-text").innerText()).includes("Reserve the hall"));
  await click("#toast button");
  await click("#taskList .check-button");
  await click("#toast button");
  await click("#taskList .delete-button");
  await click("#toast button");
  assert.equal(await page.evaluate(() => state.tasks[0].text), "Reserve a practice room");
  await click("#moreActions");
  assert(await at("#exportData").isVisible());
  await page.keyboard.press("Escape");
  await configure({startup:"today",adaptive:true,density:"compact",sidebarMode:"rail",motionStyle:"subtle",
    transitionStyle:"fade",effects:"off",journalLook:"adaptive",searchJournal:true,followTime:true});
  assert(await at("#todayView").isVisible());
  assert.deepEqual(await page.evaluate(() => {
    const {phase,paper,density,sidebarMode,motionStyle,effects} = document.body.dataset;
    return [phase,paper,density,sidebarMode,motionStyle,effects];
  }), ["evening","evening","compact","rail","subtle","off"]);
  assert((await at(".sidebar").boundingBox()).width < 100);
  await snapshot("rail");
  await page.emulateMedia({reducedMotion:"no-preference"});
  const fade = await page.evaluate(() => {
    openAppView("exams");
    return els.contentGrid.getAnimations().map(a => [a.effect.getTiming().duration, a.effect.getKeyframes()[0].translate]);
  });
  assert(fade.some(([duration,offset]) => duration === 150 && offset.startsWith("0px")));
  await page.emulateMedia({reducedMotion:"reduce"});
  await nav("time");
  assert(await at("#currentTimeLine").isVisible());
  assert(await page.evaluate(() => scrollY > 0), "Follow current time");
  await click("[data-time-block-id=warmup]");
  await click("#timeBlockStartWheel");
  await click('#journalTimeWheel [data-time-part=minute] [data-cycle="1"][data-value="25"]');
  assert.equal(await at("#timeBlockStart").inputValue(), "18:25");
  await page.keyboard.press("Escape");
  await click("#timeBlockCancel");
  await search("Violet horizon");
  await page.keyboard.press("Enter");
  assert.equal(await at("#journalDate").inputValue(),"2026-11-10");
  await wheel("#journalView",100);
  assert.equal(await at("#journalDate").inputValue(),"2026-11-11");
  await at("#journalBody").fill("Quiet page\n".repeat(30));
  assert((await at("#journalBody").boundingBox()).height > 600);
  await view("library");
  await at("#librarySearch").fill("Violet");
  assert.equal(await at("#libraryEntries button").count(),1);
  await at("#librarySearch").clear();
  await snapshot("library");
  await at("#libraryScrub").fill("10");
  assert(await page.evaluate(() => scrollY > 500));
  const tile = await page.evaluate(() => [...document.querySelectorAll("[data-period]")].find(el => {
    const r = el.getBoundingClientRect();
    return r.top >= 100 && r.bottom < innerHeight;
  }).dataset.period);
  const top = await page.evaluate(() => scrollY);
  await click('[data-period="' + tile + '"]');
  await view("library");
  assert(Math.abs(await page.evaluate(() => scrollY) - top) < 4, "Returning restores the library position");
  await wheel('[data-period="' + tile + '"]',0,40);
  assert.equal(await at("#libraryEntries").getAttribute("data-zoom"),"months");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.period),tile.slice(0,7));
  await nav("brain");
  await page.waitForTimeout(250);
  await wheel("#contentGrid",-112);
  assert(await at("#journalLibrary").isVisible());
  await page.waitForTimeout(250);
  await wheel("#contentGrid",112);
  assert(await page.evaluate(() => state.appView === "brain"));
  await configure({startup:"life",sidebarMode:"full",adaptive:false,appThemeSelect:"night",journalLook:"match",
    libraryTools:false,journalGestures:false,searchShortcut:false,navGestures:false,rememberScroll:false,
    growJournal:false,keepDrafts:false,inlineTasks:false,undoActions:false,pins:false,
    nowLine:false,followTime:false,timeWheels:false});
  assert(await at("#pinnedAreas").isHidden());
  await page.keyboard.press("Control+k");
  assert(await at("#atlasFinder").isHidden());
  await click(".folder-card strong");
  await click(".subject-tab[data-view=homework]");
  assert.equal(await at("#taskInput").inputValue(),"");
  assert.equal(await at(".edit-task").count(),0);
  await click("#taskList .check-button");
  assert.equal(await at("#toast button").count(),0);
  await nav("time");
  await view("week");
  assert(await at("#currentTimeLine").isHidden());
  assert(await at("#wakeTimeWheel").isHidden());
  await snapshot("night-schedule");
  await view("library");
  assert(await at("#librarySearch").isHidden());
  await wheel("[data-period]:first-of-type >> nth=0",0,40);
  assert.equal(await at("#libraryEntries").getAttribute("data-zoom"),"months");
  await view("journal");
  await at("#journalBody").fill("A long entry\n".repeat(32));
  assert.equal((await at("#journalBody").boundingBox()).height,220);
  await snapshot("night");
  await nav("today");
  await wheel("#contentGrid",-112);
  assert(await at("#todayView").isVisible());
  await page.setViewportSize({width:390,height:844});
  for (const section of ["today","life","map","brain","calendar","time","habits","finance","exams"]) {
    await page.evaluate(section => openAppView(section), section);
    if (section === "time") await view("library");
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await snapshot("mobile-" + section);
    if (section === "calendar") {
      const dates = at("#calendarMonth .calendar-cell");
      assert.equal((await dates.nth(0).boundingBox()).y, (await dates.nth(6).boundingBox()).y);
      await click("#calendarMonth .calendar-cell.today");
      assert(await at("#dayPlanner").isVisible());
      assert((await at("#studyList").innerText()).includes("Winter concert"));
      assert((await at("#selectedDayItems").innerText()).includes("Winter concert"));
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), section + " overflow");
  }
  await configure({calendarLayout:"list"});
  await page.evaluate(() => openAppView("calendar"));
  const days = at(".calendar-cell");
  assert((await days.nth(0).boundingBox()).y < (await days.nth(1).boundingBox()).y);
  assert.deepEqual(errors,[]);
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}, timezoneId:"Asia/Taipei",reducedMotion:"reduce"});
    page.setDefaultTimeout(4000);
    await check(page);
    console.log("PASS: Today, search privacy, task and habit undo, drafts, navigation, time controls, journal library, saved settings and mobile widths.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
