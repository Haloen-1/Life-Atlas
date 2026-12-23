const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");
const root = path.resolve(__dirname, "..");
const allowed = new Set(["index.html","atlas-ui.css","atlas-ui.js","app.js","habits.js","journal.js","controls.js","quick-capture.js","area-map.js","vendor/d3.v7.min.js","styles.css","controls.css","icon.svg","manifest.json","sw.js"]);
const server = http.createServer((req,res) => {
  const file = new URL(req.url,"http://localhost").pathname.slice(1) || "index.html";
  if (!allowed.has(file)) { res.writeHead(404).end(); return; }
  res.setHeader("Content-Type", ({".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml"})[path.extname(file)] || "application/json");
  res.end(fs.readFileSync(path.join(root,file)));
});
let browser;
(async () => {
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe"});
  const context = await browser.newContext({viewport:{width:1440,height:960},serviceWorkers:"block",reducedMotion:"reduce"});
  const page = await context.newPage(), errors=[];
  context.on("page", p => p.on("pageerror",error => errors.push(error.message)));
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const seed = async p => {
    await p.waitForSelector("#quickCaptureLauncher");
    await p.evaluate(() => {
      state.topics.push({id:"photo",parentId:"root",title:"Photography",notes:"<p>Original <strong>formatted</strong> note</p>",notesFormat:"html",createdAt:1});
      state.settings.gentleMotion=false; saveState(); render();
    });
  };
  await page.goto("http://127.0.0.1:"+server.address().port);
  await seed(page);
  await page.screenshot({path:path.join(root,"test-artifacts/areas-quick-actions.png")});
  await page.getByRole("button",{name:"Quick tasks for Photography",exact:true}).click();
  assert.equal(await page.evaluate(()=>state.selectedTopicId),"root","quick action does not navigate away");
  await page.locator("#quickText").fill("Choose one photo");
  await page.locator("#quickText").press("Enter");
  assert.deepEqual(await page.evaluate(()=>state.tasks.map(t=>[t.topicId,t.text])),[["photo","Choose one photo"]]);
  await page.locator("#quickCapture [data-mode=notes]").click();
  await page.locator("#quickText").fill("Try <soft> light");
  await page.locator("#quickCapture [type=submit]").click();
  assert.equal(await page.evaluate(()=>readAreaNote(state.topics[1].notes,"html").content.querySelector("strong").textContent),"formatted","note formatting retained");
  assert((await page.evaluate(()=>state.topics[1].notes)).includes("&lt;soft&gt;"),"quick note is escaped text");
  await page.locator("#quickCapture [data-mode=tasks]").click();
  await page.getByRole("checkbox",{name:"Complete Choose one photo"}).click();
  assert(await page.evaluate(()=>state.tasks[0].done));
  await page.locator("#quickCapture .quick-status button").click();
  assert(!await page.evaluate(()=>state.tasks[0].done));
  await page.locator("#quickText").fill("Transferred draft");
  const opened=page.waitForEvent("popup");
  await page.locator(".quick-pop").click();
  const popup=await opened;
  await popup.waitForSelector("#quickText");
  assert.equal(await popup.locator("#quickText").inputValue(),"Transferred draft");
  await popup.locator("#quickText").press("Enter");
  assert.equal(await page.evaluate(()=>state.tasks.length),2,"popup writes through owner");
  await page.evaluate(()=>{state.tasks.push({id:"external",topicId:"photo",text:"Added in main app",done:false,order:5});saveState();render();});
  await popup.getByRole("checkbox",{name:"Complete Added in main app"}).waitFor();
  await popup.getByRole("checkbox",{name:"Complete Transferred draft"}).click();
  assert(await page.evaluate(()=>state.tasks.find(t=>t.text==="Transferred draft").done));
  assert(await page.evaluate(()=>state.tasks.some(t=>t.id==="external")),"popup preserves changes made by main app");
  await popup.screenshot({path:path.join(root,"test-artifacts/quick-capture-window.png")});
  await popup.close();
  await page.locator("#quickCaptureLauncher").click();
  await page.locator("#quickCapture .quick-area-trigger").click();
  await page.locator("#quickCapture [type=search]").fill("Photography");
  await page.locator("#quickCapture .quick-area-options button").click();
  await page.locator("#quickText").fill("Do not lose this draft");
  const raw=await page.evaluate(()=>localStorage.getItem(STORAGE_KEY));
  await page.evaluate(()=>{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));saved.tasks.push({id:"other-window",text:"Other window",topicId:"photo"});localStorage.setItem(STORAGE_KEY,JSON.stringify(saved));});
  await page.locator("#quickText").press("Enter");
  assert.match(await page.locator(".quick-status").innerText(),/Another app window/);
  assert.equal(await page.locator("#quickText").inputValue(),"Do not lose this draft");
  assert(await page.evaluate(()=>JSON.parse(localStorage.getItem(STORAGE_KEY)).tasks.some(t=>t.id==="other-window")),"stale quick writes cannot erase newer data");
  await page.evaluate(raw=>localStorage.setItem(STORAGE_KEY,raw),raw);
  await page.locator(".quick-close").click();

  // Reorder at root, reuse in child and new area, and preserve after reload.
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.evaluate(()=>{state.settings.gentleMotion=true;saveState();applyAppSettings();});
  const areas=await page.locator("#subjectTabs [data-view=topics]").boundingBox();
  const notes=await page.locator("#subjectTabs [data-view=notes]").boundingBox();
  await page.mouse.move(areas.x+areas.width/2,areas.y+areas.height/2);
  await page.mouse.down();
  await page.mouse.move(notes.x+notes.width/2,notes.y+notes.height/2,{steps:12});
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(()=>state.settings.areaTabOrder),["homework","notes","topics"],"pointer drag reorders tabs");
  assert.equal(await page.locator("#subjectTabs .active").innerText(),"Areas","drag does not switch view");
  await page.locator("#childTopics .folder-card strong").click();
  assert.deepEqual(await page.locator("#subjectTabs button").allTextContents(),["Tasks","Notes","Areas"]);
  await page.locator("#subjectTabs [data-view=notes]").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  assert.deepEqual(await page.evaluate(()=>state.settings.areaTabOrder),["notes","homework","topics"]);
  await page.locator("#addChildTopic").click();
  await page.locator("#folderNameInput").fill("Editing");
  await page.locator("#folderForm [type=submit]").click();
  await page.locator("#childTopics .folder-card strong").click();
  await page.reload();
  assert.deepEqual(await page.locator("#subjectTabs button").allTextContents(),["Notes","Tasks","Areas"],"new areas inherit saved order");
  assert.deepEqual(await page.evaluate(()=>[els.notesPanel.style.order,els.taskPanel.style.order,els.folderPanel.style.order]),["1","2","3"]);
  await page.evaluate(()=>{toggleStudioDrawer(true);setStudioTab("settings");});
  await page.locator("#workspaceQuickEnabled").uncheck();
  await page.reload();
  assert(await page.locator("#quickCaptureLauncher").isHidden(),"Workspace capture preference persists");
  await page.evaluate(()=>{toggleStudioDrawer(true);setStudioTab("settings");});
  await page.locator("#workspaceQuickEnabled").check();
  await page.evaluate(()=>{toggleStudioDrawer(false);openAppView("time");selectScheduleView("journal");});
  await page.locator("#journalReminders").click();
  assert(await page.locator("#journalReminderForm").isVisible(),"direct journal settings path");
  assert.equal(await page.locator("#jrNativeTest").getAttribute("href"),"lifeatlas-reminder-test:send");
  await page.evaluate(()=>{toggleStudioDrawer(false);openAppView("life");});
  await page.locator("#quickCaptureLauncher").click();
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(root,"test-artifacts/quick-capture-mobile.png")});
  assert(await page.evaluate(()=>{const r=document.querySelector("#quickCapture").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}));

  const eligibility=await page.evaluate(()=> {
    const key=todayKey(), all=[0,1,2,3,4,5,6];
    return [
      {days:all},{days:[new Date().getDay()]},
      {mode:"interval",cadence:"days",days:all},
      {mode:"interval",cadence:"days",days:[1,3,5]},
      {mode:"interval",every:1,unit:"day"},{mode:"interval",every:2,unit:"day"},
      {mode:"interval",every:1,unit:"week"},{mode:"interval",every:1,unit:"hour"}
    ].map(h=>isDailyHabit(h,key));
  });
  assert.deepEqual(eligibility,[true,false,true,false,true,false,false,false]);
  // Old bulk batches may contain weekly habits; undo must leave those histories intact.
  await page.evaluate(()=>{
    const key=todayKey();state.habits=[
      {id:"daily",days:[0,1,2,3,4,5,6],completedDates:[key],createdAt:1},
      {id:"weekly",days:[new Date().getDay()],completedDates:[key],createdAt:1}
    ];state.habitBulkCompletions[key]=["daily","weekly"];els.habitDate.value=key;completeHabitsToday();
  });
  assert.deepEqual(await page.evaluate(()=>state.habits.map(h=>h.completedDates.length)),[0,1],"old bulk undo protects weekly history");

  // file:// is the personal app's launch mode. Test with a disposable Chrome profile.
  const fileContext=await browser.newContext({serviceWorkers:"block"});
  const filePage=await fileContext.newPage();
  await filePage.goto(pathToFileURL(path.join(root,"index.html")).href);
  await seed(filePage);
  await filePage.getByRole("button",{name:"Quick tasks for Photography",exact:true}).click();
  const fileOpened=filePage.waitForEvent("popup");
  await filePage.locator(".quick-pop").click();
  const filePopup=await fileOpened;
  await filePopup.locator("#quickText").fill("File mode task");
  await filePopup.locator("#quickText").press("Enter");
  assert.equal(await filePage.evaluate(()=>state.tasks[0].text),"File mode task","local file popup shares owner state");
  await filePage.close();
  await filePopup.waitForFunction(()=>document.querySelector(".quick-status").textContent.includes("Life Atlas was closed"));
  assert(await filePopup.locator("[type=submit]").isDisabled(),"closed owner prevents unsafe writes");
  await filePopup.close();
  assert.deepEqual(errors,[]);
  console.log("PASS: quick capture, pop-out/file mode, stale-write guard, daily-only batch, global tab order, Workspace preferences, mobile layout.");
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await browser?.close();server.close();});
