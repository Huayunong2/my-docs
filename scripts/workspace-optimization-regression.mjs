// All business requests are intercepted. This script never connects to a real API.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const {chromium}=await import(process.env.KNOWLEDGE_PLAYWRIGHT_MODULE||"playwright-core");
const origin=new URL(process.env.KNOWLEDGE_FRONTEND_ORIGIN||"http://127.0.0.1:4173").origin;
assert(["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname));
const out=process.env.KNOWLEDGE_UI_OUTPUT||"/tmp/daily-summary-workspace-optimization";await fs.mkdir(out,{recursive:true});
const body="## 处理真实问题\n\n正文用于验证阅读、代码和长内容。\n\n```rust\nfn main() { println!(\"工作台\"); }\n```\n\n"+"保持来源与复习进度，便于之后复用。".repeat(80)+"\n\n全文末尾验证标记";
const cards=Array.from({length:26},(_,i)=>({id:`synthetic-${i}`,card_type:"concept",status:i===0?"confirmed":"draft",title:i===0?"复用与来源工作台":"可持续知识整理 "+i,content:body,tags:["设计"],projects:["产品优化"],source_article_id:"",source_review_id:"",source_date:"",source_excerpt:"",created_at:"2026-10-01T10:00:00",updated_at:"2026-10-01T10:00:00",content_version:1,related_ids:[],declared_related_ids:[],usage_count:4}));
let failToday=false;let slowToday=false;
const todayRecord={id:"synthetic-today",date:"2026-10-09",title:"移动阅读记录",content:"## 阅读优先\n\n先阅读正文，再按需补记。\n\n保持来源与原始内容。",mood:"",tags:["阅读"],spaces:["产品优化"],word_count:40,created_at:"2026-10-09T10:00:00",updated_at:"2026-10-09T10:00:00"};
const events=[];let rejectMerge=true;const operations=new Map();const requests=[];const errors=[];const checks=[];const metrics=[];
const spaceFixture={name:"产品优化",kind:"project",status:"active",count:26,article_count:0,total_count:26};
const tasks=[{id:"synthetic-ai",task:"knowledge_extract",source_name:"知识整理方案 · 合成资料",date:"2026-10-10",created_at_unix:Date.parse("2026-10-10T10:00:00+08:00")/1000,status:"completed",progress_percent:100,analysis_job_id:"synthetic-source-job",usage:{prompt_tokens:120,completion_tokens:80,total_tokens:200},usage_complete:true,estimated_cost_cny:0.00056,result:{cards:[{card_type:"concept",title:cards[0].title,content:"补充候选正文，描述来源核对和实际复用。",source_excerpt:"候选原文依据",tags:["方法"],projects:["产品优化"]}]}}];
tasks.push({id:"synthetic-summary",task:"daily_summary",source_name:"今日记录",date:"2026-10-10",created_at_unix:tasks[0].created_at_unix,status:"completed",progress_percent:100,analysis_job_id:null,usage:null,usage_complete:false,estimated_cost_cny:null,result:{summary:"用户核对后的每日总结"}});
const browser=await chromium.launch({executablePath:process.env.KNOWLEDGE_CHROME_PATH||"/usr/bin/google-chrome",headless:true,args:["--disable-dev-shm-usage"]});
const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:"block"});
await context.addInitScript(()=>{if(!["http:","https:"].includes(location.protocol))return;localStorage.setItem("server_url","/api");new PerformanceObserver(list=>{window.__longTasks??=[];window.__longTasks.push(...list.getEntries().map(e=>e.duration));}).observe({type:"longtask",buffered:true});new PerformanceObserver(list=>{window.__lcp=list.getEntries().at(-1)?.startTime;}).observe({type:"largest-contentful-paint",buffered:true});new PerformanceObserver(list=>{window.__cls??=0;for(const e of list.getEntries())if(!e.hadRecentInput)window.__cls+=e.value;}).observe({type:"layout-shift",buffered:true});});
await context.route("**/*",async route=>{
 const req=route.request(),url=new URL(req.url());if(!url.pathname.startsWith("/api/"))return route.continue();const path=url.pathname.slice(4),method=req.method();requests.push({path,method,query:url.search});const send=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(data)});
 if(path==="/ai/tasks")return send(tasks.map(t=>({...t,result:null})));
 if(path.startsWith("/ai/tasks/")) { const task=tasks.find(t=>t.id===path.split("/")[3]); if(task) { await new Promise(r=>setTimeout(r,80)); return send(task); } }
 if(path==="/articles/tag-suggestions")return send(["设计"]);
 if(path==="/articles/today"){if(failToday)return route.fulfill({status:503,contentType:"text/plain",body:"合成读取失败"});if(slowToday)await new Promise(resolve=>setTimeout(resolve,250));return send(url.searchParams.get("date")===todayRecord.date?todayRecord:null);}
 if(path==="/articles/synthetic-today"&&method==="PUT"){Object.assign(todayRecord,req.postDataJSON(),{updated_at:"2026-10-10T12:00:00"});return send(todayRecord);}
 if(path==="/articles")return send({items:[],total:0,page:1,page_size:20,has_more:false});
 if(path==="/day-exemptions")return send({});
 if(path==="/knowledge-cards/summary")return send({total:cards.length,draft:25,confirmed:1,outdated:0,missing_source:26,missing_project:0,missing_tags:0,short_content:0});
 if(path==="/knowledge-cards/query"){const page=Number(url.searchParams.get("page")||1),size=Number(url.searchParams.get("page_size")||24);return send({cards:cards.slice((page-1)*size,page*size).map(c=>({...c,content:url.searchParams.get("summary")==="true"?c.content.slice(0,320):c.content})),total:cards.length,page,page_size:size,has_more:page*size<cards.length});}
 if(path==="/knowledge-cards/similar")return send([{card:cards[0],reason:"标题相同"}]);
 if(path==="/knowledge-cards/organize"){const p=req.postDataJSON();if(p.target_id&&rejectMerge){rejectMerge=false;cards[0].updated_at="2026-10-10T11:00:00";cards[0].content="其他设备更新后的最新正文。";return route.fulfill({status:409,contentType:"text/plain",body:"目标知识已经变化，请重新对照；当前编辑内容已保留。"});}if(p.target_id && p.expected_updated_at!==cards.find(c=>c.id===p.target_id)?.updated_at)return route.fulfill({status:409,contentType:"text/plain",body:"目标知识已经变化，请重新对照；当前编辑内容已保留。"});if(operations.has(p.request_id))return send(operations.get(p.request_id));const card=p.target_id?cards.find(c=>c.id===p.target_id):{...cards[0],id:`saved-${cards.length}`};Object.assign(card,p.card,{updated_at:"2026-10-09T12:00:00",content_version:2});if(!p.target_id)cards.push(card);operations.set(p.request_id,card);return send(card);}
 if(path==="/knowledge-reuse"){const filtered=events.filter(e=>!e.deleted&&(!url.searchParams.get("card_id")||e.card_id===url.searchParams.get("card_id")));return send({events:filtered,total:filtered.length,page:1,has_more:false,from:"2026-10-05",to:"2026-10-12"});}
 if(path.startsWith("/knowledge-reuse/")){const e=events.find(e=>e.id===path.split("/")[2]);if(method==="DELETE")e.deleted=true;else Object.assign(e,req.postDataJSON());return route.fulfill({status:204});}
 if(path.endsWith("/reuse")){await new Promise(r=>setTimeout(r,60));const p=req.postDataJSON(),id=path.split("/")[2];let event=events.find(e=>e.id===p.request_id);if(!event){event={id:p.request_id,card_id:id,title:cards.find(c=>c.id===id).title,used_at:"2026-10-09T10:00:00",project:"",problem:""};events.push(event);}return send(event);}
 if(path.endsWith("/sources"))return send([]);
 if(path.endsWith("/touch"))return send(cards.find(c=>c.id===path.split("/")[2]));
 if(path==="/spaces"||path==="/knowledge-cards/projects")return send([spaceFixture]);
 if(path.startsWith("/spaces/")&&method==="PATCH"){Object.assign(spaceFixture,req.postDataJSON());return send(spaceFixture);}
 if(path==="/knowledge-cards/tags")return send([{tag:"设计",count:26}]);
 if(path==="/knowledge-cards/labels")return send(cards.map(({id,title})=>({id,title})));
 if(/^\/knowledge-cards\/[^/]+$/.test(path))return send(cards.find(c=>c.id===path.split("/")[2]));
 if(path.includes("review-items")||path.startsWith("/review/history"))return send([]);
 if(path==="/review/due")return send({cards:[],stats:{due:0,total:0,new:0,learning:0,mature:0}});
 if(path==="/health")return send({version:"1.0.0",ai_config:{configured:true,api_key_configured:true},monitoring:{database_integrity:"ok",disk_usage_percent:23.5,last_backup_unix:1791511200,ai_consecutive_failures:0}});
 if(path==="/review/settings")return send({new_cards_per_day:20,session_limit:20});
 if(path==="/ai/config")return send({configured:true,api_key_configured:true,base_url:"https://example.invalid/v1",model:"synthetic-model",temperature:0.3,max_tokens:0,timeout_secs:60,retries:0,min_interval_ms:0});
 if(path==="/stats/overview")return send({days_written:0,total_words:0,avg_words:0,current_streak:0,longest_streak:0,missing_days:0,mood_counts:{}});
 if(path==="/stats/month")return send([]);
 if(path==="/stats/week")return send({from:"2026-10-05",to:"2026-10-11",days_written:0,missing_days:[],top_terms:[],total_words:0,avg_words:0});
 if(path==="/reviews/query")return send({reviews:[],total:0,page:1,page_size:24,has_more:false,draft_count:0,confirmed_count:0,current_month_weekly_drafts:0});
 if(path==="/review/stats/snapshot")return send({stats:{total:0,due:0,new:0,learning:0,mature:0,reviewed_today:0,upcoming:[],interval_distribution:[]},heatmap:[]});
 if(path==="/backups")return send([]);
 return send([],404);
});
const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error"&&(m.text().startsWith("TypeError")||/same key|unique.*key.*prop/.test(m.text())))errors.push(m.text());});
async function check(name,fn){await fn();checks.push(name);console.log("PASS",name);}
if (process.env.KNOWLEDGE_PERFORMANCE_ONLY === "1") {
 const samples=[];
 for (const width of [390,1440]) {
  await page.setViewportSize({width,height:1000});
  for (const [path,selector] of [["/knowledge/synthetic-0",".kl-reading-content .markdown-content"],["/today?date=2026-10-09",width===390 ? ".today-reading-title" : ".cm-editor"]]) {
   for(let sample=0;sample<27;sample++) {
    const start=performance.now();
    await page.goto(origin+path);
    await page.waitForFunction(selector=>{const el=document.querySelector(selector);if(!el)return false;const rect=el.getBoundingClientRect();return rect.width>0&&rect.height>0&&getComputedStyle(el).visibility!=="hidden";},selector,{polling:"raf"});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const elapsed=performance.now()-start;
    if(sample>=2) samples.push({width,path,elapsed,...await page.evaluate(()=>({lcp:window.__lcp||null,cls:window.__cls||0,longTasks:window.__longTasks||[],resources:performance.getEntriesByType("resource").length,resourceBytes:performance.getEntriesByType("resource").reduce((n,r)=>n+r.transferSize,0)}))});
   }
  }
 }
 const groups=[];
 for(const width of [390,1440])for(const path of [...new Set(samples.map(s=>s.path))]) {
  const values=samples.filter(s=>s.width===width&&s.path===path),sorted=values.map(s=>s.elapsed).sort((a,b)=>a-b);
  groups.push({width,path,samples:values.length,p95:sorted[Math.ceil(sorted.length*.95)-1],median:sorted[Math.floor(sorted.length/2)],resources:values[0].resources,resourceBytes:values[0].resourceBytes});
 }
 await fs.writeFile(out+"/performance.json",JSON.stringify({origin,conditions:"loopback, warm HTTP cache after two warmups, no throttling, same synthetic fixture, 25 samples; visible document detected each animation frame + two frames; no locator backoff delay",groups,samples,errors},null,2));
 if(process.env.KNOWLEDGE_PERFORMANCE_BASELINE) {
  const baseline=JSON.parse(await fs.readFile(process.env.KNOWLEDGE_PERFORMANCE_BASELINE,"utf8"));
  const comparison=groups.map(group=>{const old=baseline.groups.find(g=>g.width===group.width&&g.path===group.path);assert(old?.p95>0);return {...group,baselineP95:old.p95,changePercent:(group.p95/old.p95-1)*100};});
  await fs.writeFile(out+"/comparison.json",JSON.stringify(comparison,null,2));
  assert(comparison.every(group=>group.changePercent<=10),"unchanged reading scenarios must not regress p95 by more than 10%");
 }
 console.log(JSON.stringify(groups,null,2));await browser.close();process.exit(errors.length?1:0);
}
try{
 await check("summary list opens one reader and leaves empty reuse history closed",async()=>{await page.goto(origin+"/knowledge/synthetic-0");await page.locator(".kl-reading").waitFor();await page.getByText("全文末尾验证标记",{exact:false}).first().waitFor();assert.equal(await page.locator("[data-knowledge-reuse-panel]").count(),1,"one compact reuse entry per knowledge reader");assert.equal(requests.filter(r=>r.path==="/knowledge-reuse").length,0,"do not fetch empty history before it is opened");assert.equal(events.length,0);});
 await check("only one reuse bar is rendered per knowledge reader",async()=>{for(let i=0;i<3;i++){await page.locator(".ko-organize-existing > summary").click();await page.locator(".ko-organize-existing > summary").click();assert.equal(await page.locator("[data-knowledge-reuse-panel]").count(),1,"re-rendering never leaves duplicate reuse panels");}});
 await check("wide panels resize by keyboard, preserve scroll and restore local preference",async()=>{
  const handle=page.getByRole("separator",{name:"调整知识列表与阅读区宽度",exact:true});
  const list=page.locator(".kl-library"),before=await list.boundingBox();
  await handle.focus();await page.keyboard.press("ArrowRight");await page.waitForTimeout(80);
  const after=await list.boundingBox();assert(after.width>before.width&&after.width>=260&&after.width<=421);
  await page.locator(".kl-library-scroll").evaluate(e=>{e.scrollTop=300;});await page.waitForTimeout(40);
  const scroll=await page.locator(".kl-library-scroll").evaluate(e=>e.scrollTop);
  await page.setViewportSize({width:1024,height:1000});await page.locator("#knowledge-split").waitFor({state:"hidden"});assert(await list.isHidden());assert(await page.locator(".kl-reading").isVisible());
  await page.setViewportSize({width:1440,height:1000});await page.locator("#knowledge-split").waitFor();await page.waitForTimeout(80);
  assert(Math.abs(await page.locator(".kl-library-scroll").evaluate(e=>e.scrollTop)-scroll)<=2);
  await page.screenshot({path:out+"/knowledge-wide-split.png"});
  await page.goto(origin+"/knowledge/synthetic-0");await page.locator("#knowledge-split").waitFor();assert(Math.abs((await list.boundingBox()).width-after.width)<2);
 });
 await check("knowledge library return restores the actual internal list position",async()=>{
  await page.goto(origin+"/knowledge");const link=page.locator(".kl-card-link").nth(15);await link.waitFor();await link.scrollIntoViewIfNeeded();
  const position=await page.locator(".kl-library-scroll").evaluate(e=>e.scrollTop);assert(position>100);
  const selectedId=await link.getAttribute("data-card-id");await link.click();await page.locator(".kl-reading").waitFor();
  await page.getByRole("button",{name:"返回知识库",exact:true}).click();
  await page.locator('.knowledge-hub[data-detail="false"] .kl-card-link').first().waitFor();await page.waitForTimeout(120);
  assert(Math.abs(await page.locator(".kl-library-scroll").evaluate(e=>e.scrollTop)-position)<=2);
  assert.equal(await page.locator(".kl-card[data-active=true] .kl-card-link").getAttribute("data-card-id"),selectedId);
  await page.goto(origin+"/knowledge/synthetic-0");await page.locator(".kl-reading").waitFor();
 });
 await check("space icons support presets and local SVG imports without image requests",async()=>{
  await page.goto(origin+"/knowledge");
  const manage=page.getByRole("button",{name:"管理空间",exact:true});
  const openEditor=async()=>{await manage.click();await page.getByRole("button",{name:"编辑空间：产品优化"}).click();};
  await openEditor();
  const dialog=page.getByRole("dialog",{name:"空间管理",exact:true});
  const listPanel=dialog.getByRole("region",{name:"空间列表"}).locator(".ui-panel-muted");
  const formPanel=dialog.locator("form");
  assert.equal(await dialog.getByText("空间目录",{exact:true}).count(),0);
  assert.equal(await listPanel.getByRole("button",{name:"新建空间",exact:true}).count(),0);
  for(const width of [768,1024,1440]){
   await page.setViewportSize({width,height:1000});
   const listBox=await listPanel.boundingBox(),formBox=await formPanel.boundingBox();
   assert(listBox&&formBox&&listBox.x+listBox.width<formBox.x);
   assert(Math.abs(listBox.width-formBox.width)<1&&Math.abs(listBox.height-formBox.height)<1&&Math.abs(listBox.y-formBox.y)<1);
  }
  await dialog.screenshot({path:out+"/space-manager-equal-columns.png"});
  await formPanel.getByRole("button",{name:"新建空间",exact:true}).click();
  assert.equal(await formPanel.getByLabel("名称",{exact:true}).inputValue(),"");
  assert(await formPanel.getByRole("button",{name:"创建空间",exact:true}).isDisabled());
  await dialog.getByRole("button",{name:"编辑空间：产品优化"}).click();
  const picker=page.getByRole("combobox",{name:"空间图标"});
  await picker.press("Enter");
  await page.getByRole("option",{name:"代码",exact:true}).click();
  await page.getByRole("button",{name:"保存修改",exact:true}).click();
  await page.getByRole("button",{name:"编辑空间：产品优化"}).waitFor();
  assert.equal(spaceFixture.icon,"code");
  const file=page.locator('input[aria-label="导入空间图标"]');
  await file.setInputFiles({name:"invalid.svg",mimeType:"image/svg+xml",buffer:Buffer.from("<invalid/>")});
  await page.getByRole("alert").filter({hasText:"无法读取这张图片"}).waitFor();
  assert.match(await picker.innerText(),/代码/);
  await file.setInputFiles({name:"space.svg",mimeType:"image/svg+xml",buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" rx="4" fill="#3154D5"/></svg>')});
  await picker.getByText("已导入").waitFor();
  await page.getByRole("button",{name:"保存修改",exact:true}).click();
  await page.getByRole("button",{name:"编辑空间：产品优化"}).waitFor();
  assert.match(spaceFixture.icon,/^png:iVBORw0KGgo/);
  assert(spaceFixture.icon.length<=6004);
  await page.getByRole("button",{name:"关闭空间管理"}).click();
  await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="管理空间");
  await page.reload();
  const image=page.locator(".kl-folders .kl-folder img");
  await image.waitFor();
  await image.evaluate(element=>element.decode());
  assert.equal(await image.evaluate(element=>element.naturalWidth),32);
  assert.match(await image.getAttribute("src"),/^data:image\/png;base64,/);
  assert.equal(await page.evaluate(()=>performance.getEntriesByType("resource").filter(entry=>entry.initiatorType==="img"&&entry.name.startsWith(location.origin)&&!entry.name.endsWith("/icon.svg")).length),0);
  await page.screenshot({path:out+"/knowledge-space-icons.png"});
  await page.setViewportSize({width:320,height:568});
  await page.goto(origin+"/knowledge");
  await page.locator(".kl-card-link").first().waitFor();
  await page.locator(".knowledge-hub").getByRole("button",{name:"知识库操作",exact:true}).click();
  await page.getByRole("menuitem",{name:"管理空间"}).click();
  await page.getByRole("button",{name:"编辑空间：产品优化"}).click();
  assert((await formPanel.boundingBox()).y<(await listPanel.boundingBox()).y);
  await picker.scrollIntoViewIfNeeded();
  const pickerBox=await picker.boundingBox();
  assert(pickerBox&&pickerBox.x>=0&&pickerBox.y>=0&&pickerBox.x+pickerBox.width<=320&&pickerBox.y+pickerBox.height<=568);
  await page.screenshot({path:out+"/space-icon-picker-mobile.png"});
  await page.getByRole("button",{name:"保存修改",exact:true}).scrollIntoViewIfNeeded();
  assert(await page.getByRole("button",{name:"保存修改",exact:true}).isVisible());
  await page.keyboard.press("Escape");
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(origin+"/knowledge/synthetic-0");
  await page.locator(".kl-reading").waitFor();
 });
 await check("settings disclosures highlight only the arrow and remain keyboard operable",async()=>{
  for(const theme of ["dark","light"]){
   await page.emulateMedia({colorScheme:theme});
   for(const [tab,titles] of [["connect",["本机连接配置"]],["ai",["高级路由与模型档案","默认生成参数"]]]){
    await page.goto(origin+"/settings?tab="+tab);
    for(const title of titles){
     const summary=page.locator(".settings-disclosure-summary").filter({hasText:title});
     const arrow=summary.locator("svg");
     await summary.scrollIntoViewIfNeeded();
     await page.mouse.move(0,0);
     const background=await summary.evaluate(element=>getComputedStyle(element).backgroundColor);
     const arrowBackground=await arrow.evaluate(element=>getComputedStyle(element).backgroundColor);
     await summary.hover();
     assert.equal(await summary.evaluate(element=>getComputedStyle(element).backgroundColor),background);
     assert.notEqual(await arrow.evaluate(element=>getComputedStyle(element).backgroundColor),arrowBackground);
     await summary.press("Enter");
     assert(await summary.evaluate(element=>element.parentElement.open));
     await summary.press("Space");
     assert.equal(await summary.evaluate(element=>element.parentElement.open),false);
     await summary.screenshot({path:out+`/disclosure-${title}-${theme}.png`});
    }
   }
  }
  await page.goto(origin+"/knowledge/synthetic-0");
  await page.locator(".kl-reading").waitFor();
 });
 await check("idle AI usage stays hidden, with manual access in settings",async()=>{
  assert.equal(await page.locator("#ai-task-launcher").count(),0);
  assert.equal(requests.filter(request=>request.path==="/ai/tasks").length,0);
  await page.goto(origin+"/settings?tab=ai");
  const manual=page.getByRole("button",{name:"查看 AI 用量与任务"});
  await manual.click();
  await page.locator(".ko-task-dialog").waitFor();
  await page.locator(".ko-task-dialog").getByText("每日总结", { exact: true }).waitFor();
  assert.equal(await page.locator("#ai-task-launcher").count(),0);
  assert(!await page.evaluate(()=>performance.getEntriesByType("resource").some(e=>/\/(CandidateOrganizer|MarkdownContent)-[^/]+\.js/.test(e.name))),"the usage overview loads neither the candidate form nor Markdown");
  const idleReads=requests.filter(request=>request.path==="/ai/tasks").length;
  await page.waitForTimeout(1800);
  assert.equal(requests.filter(request=>request.path==="/ai/tasks").length,idleReads,"idle panels skip active polling");
  await page.setViewportSize({width:320,height:480});
  const taskList=page.getByRole("navigation",{name:"AI 任务列表"});
  const entry=taskList.getByRole("button",{name:/每日总结/});
  await entry.click();
  const back=page.getByRole("button",{name:"返回用量概览"});
  await page.waitForFunction(()=>document.activeElement?.textContent==="返回用量概览");
  await page.getByText("用户核对后的每日总结",{exact:true}).waitFor();
  await back.press("Enter");
  assert(await entry.evaluate(el=>el===document.activeElement));
  await page.setViewportSize({width:1440,height:900});
  await page.keyboard.press("Escape");
  await manual.evaluate(element=>new Promise(resolve=>requestAnimationFrame(resolve)));
  assert(await manual.evaluate(element=>element===document.activeElement));
  await page.goto(origin+"/knowledge/synthetic-0");
  await page.locator(".kl-reading").waitFor();
  tasks[1].status="running";
  await page.evaluate(()=>window.dispatchEvent(new Event("ai-tasks-changed")));
  await page.locator("#ai-task-launcher").waitFor();
 });
 await check("floating AI usage button drags, opens its panel and restores focus",async()=>{const launcher=page.locator("#ai-task-launcher"),before=await launcher.boundingBox();assert(before);await page.mouse.move(before.x+before.width/2,before.y+before.height/2);await page.mouse.down();await page.mouse.move(before.x+before.width/2-90,before.y+before.height/2-70,{steps:6});await page.mouse.up();const after=await launcher.boundingBox();assert(after&&Math.abs(after.x-before.x)>30,"launcher moved with pointer");assert(await page.evaluate(()=>!!localStorage.getItem("ai-usage-launcher-position-v1")),"drag position persists locally");await launcher.click();await page.getByRole("dialog",{name:/AI 用量与任务/}).waitFor();assert((await page.locator(".ko-task-dialog").boundingBox()).height<=361,"overview stays compact before selecting a task");await page.keyboard.press("Escape");await page.getByRole("dialog",{name:/AI 用量与任务/}).waitFor({state:"hidden"});assert(await launcher.evaluate(e=>e===document.activeElement),"closing the popup restores focus to its button");});
 await check("one click creates actual reuse, detail dismissal preserves one history entry",async()=>{await page.getByRole("button",{name:"记录本次使用",exact:true}).dblclick();await page.getByText("已记录一次，可选填使用场景。",{exact:true}).waitFor();assert(await page.getByRole("button",{name:"记录本次使用",exact:true}).isDisabled(),"finish optional details before recording again");await page.getByRole("button",{name:"稍后补充",exact:true}).click();assert.equal(events.length,1);assert.equal(events[0].deleted,undefined);assert.equal(await page.locator("[data-knowledge-reuse-panel]").count(),1);await page.getByRole("button",{name:/收起历史/}).click();assert.equal(requests.filter(r=>r.path==="/knowledge-reuse").length,1);});
 await check("reuse supports optional context and explicit undo",async()=>{await page.getByRole("button",{name:/查看历史/}).click();await page.getByRole("button",{name:"补充详情",exact:true}).click();await page.getByText("补充这次复用的使用场景。",{exact:true}).waitFor();await page.getByRole("combobox",{name:"用于哪个项目",exact:true}).click();await page.getByRole("option",{name:"产品优化",exact:true}).click();await page.getByLabel("解决了什么问题").fill("减少候选整理步骤");await page.getByRole("button",{name:"保存详情",exact:true}).click();assert.equal(events[0].problem,"减少候选整理步骤");await page.locator(".ko-reuse").screenshot({path:`${out}/reuse-panel.png`});});
 await check("candidate edits and multi-value typing survive switching AI tasks",async()=>{await page.locator("#ai-task-launcher").click();await page.locator('.ko-task-grid nav button').first().click();await page.getByLabel("正文",{exact:true}).fill("保留用户编辑的候选正文。");await page.getByLabel("标签",{exact:true}).fill("");await page.getByLabel("标签",{exact:true}).pressSequentially("方法, 复用");assert.equal(await page.getByLabel("标签",{exact:true}).inputValue(),"方法, 复用");await page.getByLabel("空间",{exact:true}).fill("");await page.getByLabel("空间",{exact:true}).pressSequentially("产品优化, 工作台");assert.equal(await page.getByLabel("空间",{exact:true}).inputValue(),"产品优化, 工作台");await page.locator('.ko-task-grid nav button').nth(1).click();await page.getByText("用户核对后的每日总结",{exact:true}).waitFor();assert.equal(await page.getByRole("link",{name:"返回原记录",exact:true}).getAttribute("href"),"/today?date=2026-10-10");await page.evaluate(()=>{Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__copiedSummary=text;}}});});await page.getByRole("button",{name:"复制总结",exact:true}).click();assert.equal(await page.evaluate(()=>window.__copiedSummary),"用户核对后的每日总结");await page.locator('.ko-task-grid nav button').first().click();await page.getByLabel("正文",{exact:true}).waitFor();assert.equal(await page.getByLabel("正文",{exact:true}).inputValue(),"保留用户编辑的候选正文。");assert.equal(await page.getByLabel("标签",{exact:true}).inputValue(),"方法, 复用");await page.getByRole("button",{name:"返回用量概览",exact:true}).click();assert((await page.locator(".ko-task-dialog").boundingBox()).height<=361);await page.keyboard.press("Escape");});
 await check("candidate merge retains edits after conflict",async()=>{await page.getByRole("button",{name:/AI 使用情况与任务/}).click();await page.locator('.ko-task-grid nav button').first().click();await page.locator('.ko-task-title h3').waitFor();const {titleBox,closeBox}=await page.locator('.ko-task-dialog').evaluate(panel=>({titleBox:panel.querySelector('header h2').getBoundingClientRect().toJSON(),closeBox:panel.querySelector('button[aria-label="关闭 AI 用量与任务"]').getBoundingClientRect().toJSON()}));assert(Math.abs(titleBox.y-closeBox.y)<24&&closeBox.x>titleBox.x+titleBox.width,'close button stays beside the title');await page.locator('.ko-task-dialog').screenshot({path:out+'/ai-usage-overview.png'});await page.locator('.ko-similar .ko-match').first().click();await page.getByLabel("最终正文").fill("人工核对后的合并正文，保留双方来源。");await page.keyboard.press("Escape");await page.locator("#ai-task-launcher").click();await page.getByLabel("最终正文",{exact:true}).waitFor();assert.equal(await page.getByLabel("最终正文",{exact:true}).inputValue(),"人工核对后的合并正文，保留双方来源。","closing the panel preserves the merge draft");await page.locator(".ko-task-grid nav button").nth(1).click();await page.getByText("用户核对后的每日总结",{exact:true}).waitFor();await page.locator(".ko-task-grid nav button").first().click();assert.equal(await page.getByLabel("最终正文",{exact:true}).inputValue(),"人工核对后的合并正文，保留双方来源。","switching tasks preserves the merge draft");await page.getByRole("button",{name:"确认合并",exact:true}).click();await page.getByRole("alert").filter({hasText:"目标知识已经变化"}).waitFor();assert.equal(await page.getByLabel("最终正文").inputValue(),"人工核对后的合并正文，保留双方来源。");await page.locator(".ko-task-dialog").screenshot({path:`${out}/candidate-merge.png`});assert(await page.getByRole("button",{name:"确认合并",exact:true}).isDisabled(),"stale version cannot be resubmitted");await page.getByRole("button",{name:"读取最新版本并重新对照",exact:true}).click();await page.getByText("已读取最新版本。你的编辑内容已保留，请对照后再次确认。",{exact:true}).waitFor();assert.equal(await page.getByLabel("最终正文").inputValue(),"人工核对后的合并正文，保留双方来源。");await page.getByText("其他设备更新后的最新正文。",{exact:true}).waitFor();await page.getByRole("button",{name:"确认合并",exact:true}).click();await page.getByText("本任务的候选知识已处理完成。",{exact:true}).waitFor();assert.equal(cards[0].usage_count,4);await page.locator(".ko-task-grid nav button").nth(1).click();await page.getByText("用户核对后的每日总结",{exact:true}).waitFor();await page.locator(".ko-task-grid nav button").first().click();await page.getByText("本任务的候选知识已处理完成。",{exact:true}).waitFor();assert.equal(await page.getByLabel("正文",{exact:true}).count(),0,"processed candidate stays processed when returning to the task");await page.keyboard.press("Escape");await page.locator(".ko-task-dialog").waitFor({state:"hidden"});assert(await page.locator(".ko-task-launcher").evaluate(e=>e===document.activeElement),"task dialog restores keyboard focus");});
 await check("completed AI task hides the desktop launcher",async()=>{
  tasks[1].status="completed";
  await page.locator("#ai-task-launcher").waitFor({state:"hidden"});
 });
 await check("simple display preserves settings and runtime overview is readable",async()=>{await page.goto(origin+"/settings?tab=appearance");await page.getByLabel("简洁显示",{exact:false}).check();assert.equal(await page.evaluate(()=>document.documentElement.dataset.simpleDisplay),"true");await page.goto(origin+"/settings?tab=connect");await page.getByRole("heading",{name:"运行概览",exact:true}).waitFor();await page.getByText("23.5%",{exact:true}).waitFor();});
 await check("existing drafts confirm through the shared organizer",async()=>{await page.goto(origin+"/knowledge/synthetic-1");await page.locator(".ko-organize-existing > summary").click();await page.getByRole("button",{name:"确认入库",exact:true}).click();await page.waitForTimeout(200);assert.equal(cards[1].status,"confirmed");assert.equal(cards[1].id,"synthetic-1");});
 await check("mobile supplementary editing saves without replacing record content",async()=>{
 await page.setViewportSize({width:390,height:844});await page.goto(origin+"/today?date="+todayRecord.date);await page.locator(".today-reading-title").waitFor();const original=todayRecord.content;await page.getByRole("button",{name:"补记",exact:true}).click();await page.getByLabel("今日记录标题",{exact:true}).fill("移动阅读记录 · 已补记");await page.locator(".cm-content").click();await page.locator(".cm-content").press("Control+End");await page.keyboard.insertText("\n\n补记：手机端追加的阅读笔记。");await page.getByRole("button",{name:"返回阅读",exact:true}).click();await page.getByRole("button",{name:"今日记录操作",exact:true}).click();await page.getByRole("button",{name:"立即保存",exact:true}).click();await page.waitForFunction(()=>document.querySelector(".journal-cover [role=status]")?.textContent.includes("已同步"));assert.equal(todayRecord.title,"移动阅读记录 · 已补记");assert.equal(todayRecord.content,original+"\n\n补记：手机端追加的阅读笔记。");assert.deepEqual(todayRecord.tags,["阅读"]);assert.deepEqual(todayRecord.spaces,["产品优化"]);await page.screenshot({path:out+"/today-mobile-saved.png"});
 });
 await check("one editor keeps selection, undo and width across focus and responsive layouts", async () => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto(origin+"/today?date="+todayRecord.date);
  const editor = page.locator(".cm-content");
  await editor.waitFor();
  const node = await editor.elementHandle();
  const separator = page.getByRole("separator", { name: "调整编辑与预览区宽度" });
  await separator.press("ArrowLeft");
  const original = await editor.innerText();
  const first = page.locator(".today-editor-pane");
  const width = (await first.boundingBox()).width;
  await editor.press("Control+Home");
  await page.keyboard.insertText("test");
  await page.keyboard.press("Shift+Home");
  const sameSelection = async () => {
    assert(await editor.evaluate((current, initial) => current === initial, node));
    await editor.focus();
    await page.waitForFunction(() => window.getSelection()?.toString() === "test");
  };
  await sameSelection();
  await page.getByRole("button", { name: "专注编辑", exact: true }).click();
  await separator.waitFor({state:"hidden"});
  await sameSelection();
  await page.keyboard.press("Escape");
  await separator.waitFor();
  await page.setViewportSize({width:1024,height:580});
  await page.getByRole("button", { name: "阅读预览", exact: true }).click();
  await first.waitFor({state:"hidden"});
  await page.getByRole("button", { name: "编辑记录", exact: true }).click();
  await sameSelection();
  assert((await first.boundingBox()).width > 700);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button", { name: "补记", exact: true }).click();
  await sameSelection();
  await page.setViewportSize({width:1440,height:900});
  await separator.waitFor();
  await page.waitForFunction(w => Math.abs(document.querySelector(".today-editor-pane").getBoundingClientRect().width - w) <= 2, width);
  await sameSelection();
  await page.keyboard.press("Control+z");
  assert.equal(await editor.innerText(), original);
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => document.querySelector(".journal-status")?.textContent.includes("已同步"));
  await page.getByRole("button", {name:"前一天"}).click();
  await page.waitForFunction(initial => !initial.isConnected, node);
  await editor.press("Control+z");
  await editor.locator(".cm-placeholder").waitFor();
  assert.equal((await editor.innerText()).trim(), "记录 2026-10-08 的进展、想法与收获…", "undo must never expose another date");
 });
 await check("late or unavailable editor resources preserve the selected record", async () => {
  await page.setViewportSize({width:1440,height:900});
  const chunk = "**/assets/WorkbenchSplit-*.js";
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(chunk, async route => { await gate; await route.continue(); });
  await page.goto(origin+"/today?date="+todayRecord.date);
  await page.locator(".workbench-split-loading").waitFor();
  await page.getByRole("button", {name:"前一天"}).click();
  await page.waitForURL(url => url.searchParams.get("date") === "2026-10-08");
  release();
  await page.locator(".cm-content").waitFor();
  await page.locator(".cm-content .cm-placeholder").waitFor();
  assert.equal((await page.locator(".cm-content").innerText()).trim(), "记录 2026-10-08 的进展、想法与收获…");
  await page.unroute(chunk);
  await page.route(chunk, route => route.abort());
  await page.goto(origin+"/today?date="+todayRecord.date);
  await page.locator(".workbench-split-fallback .cm-content").waitFor();
  assert.equal((await page.locator(".cm-content .cm-line").allTextContents()).join("\n"), todayRecord.content);
  await page.unroute(chunk);
  const editorChunk = "**/assets/MarkdownEditor-*.js";
  await page.route(editorChunk, route => route.abort());
  await page.goto(origin+"/today?date="+todayRecord.date);
  const plain = page.locator('.today-writing-surface textarea');
  await plain.waitFor();
  assert.equal(await plain.inputValue(), todayRecord.content);
  assert(await plain.isEditable());
  await page.unroute(editorChunk);
 });
 await check("mobile search reading returns to its query and actual scroll position",async()=>{
 await page.setViewportSize({width:390,height:844});await page.goto(origin+"/search?q=可持续&scope=cards");await page.locator(".find-main").nth(6).waitFor();const target=page.locator(".find-main").nth(6);const selectedId=await target.getAttribute("data-card-id");assert(selectedId);await target.scrollIntoViewIfNeeded();const before=await page.evaluate(()=>({main:document.getElementById("main-content").scrollTop,results:document.querySelector(".find-list").scrollTop}));assert(Math.max(before.main,before.results)>100,"exercise a genuinely scrolled result list");const previous=page.url();await target.click();await page.locator(".kl-reading").waitFor();assert((await page.locator(".kl-reading-content").boundingBox()).y<260);assert.equal(await page.locator(".kl-entry-info").getAttribute("open"),null);await page.getByRole("button",{name:"返回搜索结果",exact:true}).click();await page.waitForURL(previous);await page.locator(".find-main").nth(6).waitFor();await page.waitForTimeout(150);assert.equal(await page.getByRole("searchbox",{name:"搜索记录、知识或复盘"}).inputValue(),"可持续");const after=await page.evaluate(()=>({main:document.getElementById("main-content").scrollTop,results:document.querySelector(".find-list").scrollTop}));assert(Math.abs(after.main-before.main)<=2&&Math.abs(after.results-before.results)<=2,`search position restored: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("data-card-id")),selectedId,"return restores focus without moving the result list");await page.screenshot({path:out+"/search-return-restored.png"});
 });
 await check("mobile reading distinguishes loading, failed requests and confirmed empty dates",async()=>{
 failToday=true;await page.goto(origin+"/today?date=2026-10-08");await page.getByRole("heading",{name:"暂时无法读取记录",exact:true}).waitFor();assert.equal(await page.getByRole("heading",{name:"这一天还没有记录",exact:true}).count(),0);failToday=false;slowToday=true;await page.getByRole("button",{name:"重新读取",exact:true}).click();await page.getByText("正在读取记录…",{exact:true}).waitFor();assert(await page.getByRole("button",{name:"补记",exact:true}).isDisabled());await page.getByRole("heading",{name:"这一天还没有记录",exact:true}).waitFor();await page.locator(".journal-cover [role=status]").filter({hasText:"尚无记录"}).waitFor();slowToday=false;
 });
 // Unload the old reader before changing width: its media-change request must not be counted as a new-page request.
 for(const width of [360,390,430,768,1024,1440])for(const theme of ["light","dark"]){await page.evaluate(theme=>{localStorage.setItem("themeMode",theme);localStorage.setItem("simple-display","0");},theme);await page.goto("about:blank");await page.setViewportSize({width,height:1000});const beforeWallpapers=requests.filter(r=>r.path.startsWith("/wallpapers")).length;await page.goto(origin+"/knowledge/synthetic-1");await page.locator(".kl-reading").waitFor();await page.waitForTimeout(200);assert.equal(requests.filter(r=>r.path.startsWith("/wallpapers")).length-beforeWallpapers,0,"no wallpaper request");assert.equal(await page.evaluate(()=>document.documentElement.classList.contains("dark")),theme==="dark");const contrast=await page.evaluate(()=>{
 const probe=document.createElement("span"),canvas=document.createElement("canvas");canvas.width=canvas.height=1;document.body.append(probe);const ctx=canvas.getContext("2d");
 const rgb=role=>{probe.style.color=`var(${role})`;ctx.clearRect(0,0,1,1);ctx.fillStyle=getComputedStyle(probe).color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};
 const luminance=color=>color.map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}).reduce((n,c,i)=>n+c*[.2126,.7152,.0722][i],0);
 const background=luminance(rgb("--ui-surface"));const ratios=Object.fromEntries(["--ui-text","--ui-text-muted","--ui-text-subtle"].map(role=>{const text=luminance(rgb(role));return [role,(Math.max(text,background)+.05)/(Math.min(text,background)+.05)];}));probe.remove();return ratios;
 });assert(Object.values(contrast).every(value=>value>=4.5),`text contrast ${theme}: ${JSON.stringify(contrast)}`);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`overflow ${width} ${theme}`);await page.screenshot({path:`${out}/knowledge-${width}-${theme}.png`});if(width===390&&theme==="dark"){
 assert.equal(await page.locator(".kl-reading").evaluate(e=>getComputedStyle(e).backgroundImage),"none","mobile reading surface has no image background");
 const main=await page.locator("#main-content").boundingBox(),nav=await page.locator(".shell-mobile-nav").boundingBox();assert(main.y+main.height<=nav.y+1,"reading viewport ends above bottom navigation");assert(await page.locator("#ai-task-launcher").isHidden(),"idle mobile launcher does not cover text");assert(await page.locator(".kl-page-header").isHidden());assert(await page.locator(".kl-detail-tabs").isHidden());
 await page.getByRole("button",{name:"知识操作",exact:true}).click();await page.getByRole("button",{name:"编辑知识",exact:true}).click();await page.getByLabel("知识标题",{exact:true}).waitFor();await page.getByRole("button",{name:"知识操作",exact:true}).click();await page.getByRole("button",{name:"阅读正文",exact:true}).click();await page.locator(".kl-reading").waitFor();
 await page.getByRole("button",{name:"打开更多入口",exact:true}).click();
 assert.equal(await page.getByRole("button",{name:"AI 用量与任务",exact:true}).count(),0);
 await page.keyboard.press("Escape");
 tasks[1].status="running";
 await page.evaluate(()=>window.dispatchEvent(new Event("ai-tasks-changed")));
 await page.locator("#ai-task-launcher").waitFor();
 await page.getByRole("button",{name:"打开更多入口",exact:true}).click();await page.getByRole("button",{name:"AI 用量与任务",exact:true}).click();await page.getByRole("dialog",{name:/AI 用量与任务/}).waitFor();assert(await page.locator(".ko-task-overlay").isVisible());
 await page.locator(".ko-task-dialog").evaluate(panel=>Promise.all(panel.getAnimations().map(animation=>animation.finished)));
 const sheet=await page.locator(".ko-task-dialog").boundingBox();assert(sheet.x===0&&Math.abs(sheet.width-width)<2&&Math.abs(sheet.y+sheet.height-1000)<2,"mobile AI is an edge-to-edge bottom sheet");
 await page.screenshot({path:out+"/ai-usage-mobile-dark.png"});await page.keyboard.press("Escape");await page.getByRole("dialog",{name:/AI 用量与任务/}).waitFor({state:"hidden"});await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="打开更多入口");
 await page.getByRole("button",{name:"打开更多入口",exact:true}).click();await page.getByRole("button",{name:"AI 用量与任务",exact:true}).click();await page.getByRole("dialog",{name:/AI 用量与任务/}).waitFor();await page.locator(".ko-task-grid nav button").first().click();await page.getByLabel("正文",{exact:true}).waitFor();await page.setViewportSize({width:390,height:500});await page.waitForTimeout(100);await page.getByRole("button",{name:"确认入库",exact:true}).scrollIntoViewIfNeeded();const action=await page.getByRole("button",{name:"确认入库",exact:true}).boundingBox();assert(action&&action.y>=0&&action.y+action.height<=500,"short viewport keeps candidate confirmation reachable");await page.screenshot({path:out+"/ai-usage-mobile-short.png"});await page.evaluate(()=>{Object.defineProperty(visualViewport,"height",{configurable:true,value:420});Object.defineProperty(visualViewport,"offsetTop",{configurable:true,value:0});visualViewport.dispatchEvent(new Event("resize"));});await page.waitForTimeout(100);await page.getByRole("button",{name:"确认入库",exact:true}).scrollIntoViewIfNeeded();// Chromium rounds scrollTop to a CSS pixel; use the same 1px geometry tolerance as navigation checks.
 const keyboardAction=await page.getByRole("button",{name:"确认入库",exact:true}).boundingBox();await fs.writeFile(out+"/keyboard-geometry.json",JSON.stringify(await page.evaluate(()=>{const names=["#ai-task-panel",".ko-task-body",".ko-task-detail",".ko-actions"];return names.map(name=>{const e=document.querySelector(name),s=getComputedStyle(e);return {name,rect:e.getBoundingClientRect().toJSON(),scrollTop:e.scrollTop,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,padding:s.padding,overflow:s.overflow,height:s.height,bottom:s.bottom};});}),null,2));assert(keyboardAction.y>=0&&keyboardAction.y+keyboardAction.height<=421,`visual viewport keeps confirmation above the emulated keyboard: ${JSON.stringify(keyboardAction)}`);await page.screenshot({path:out+"/ai-usage-mobile-keyboard.png"});await page.evaluate(()=>{delete visualViewport.height;delete visualViewport.offsetTop;visualViewport.dispatchEvent(new Event("resize"));});await page.keyboard.press("Escape");await page.setViewportSize({width:390,height:1000});
 tasks[1].status="running";await page.evaluate(()=>window.dispatchEvent(new Event("ai-tasks-changed")));await page.locator('#ai-task-launcher[data-running="true"]').waitFor({state:"visible"});const reading=await page.locator("#main-content").boundingBox(),bar=await page.locator("#ai-task-launcher").boundingBox(),navigation=await page.locator(".shell-mobile-nav").boundingBox();assert(reading.y+reading.height<=bar.y+1&&bar.y+bar.height<=navigation.y+1,"running task occupies reserved space outside the reading viewport");await page.screenshot({path:out+"/knowledge-mobile-running-task.png"});await page.locator("#ai-task-launcher").click();await page.getByRole("dialog",{name:/AI 用量与任务/}).waitFor();await page.getByRole("button",{name:"关闭 AI 用量与任务",exact:true}).click();tasks[1].status="completed";await page.evaluate(()=>window.dispatchEvent(new Event("ai-tasks-changed")));await page.locator("#ai-task-launcher").waitFor({state:"hidden"});
 checks.push("mobile reading, task sheet, short viewport and running status never overlap navigation");

 }metrics.push({width,theme,...await page.evaluate(()=>({lcp:window.__lcp||null,cls:window.__cls||0,longTasks:window.__longTasks||[],resources:performance.getEntriesByType("resource").length}))});}
  await check("editing a review question preserves form focus and does not reload the list on cancel", async () => {
    const previous = page.viewportSize();
    await page.setViewportSize({width:1440,height:900});
    const from=requests.length;
    await page.goto(origin+"/knowledge/synthetic-0");
    const start = requests.length;
    await page.locator(".kl-detail-toolbar").getByRole("button",{name:"复习",exact:true}).click();
    const panel = page.locator("#knowledge-review-panel");
    const create = panel.getByRole("button",{name:"添加复习题",exact:true});
    await create.click();
    const prompt = panel.getByRole("textbox",{name:"问题",exact:true});
    await prompt.waitFor();
    assert(await prompt.evaluate(el => el === document.activeElement));
    await panel.getByRole("button",{name:"保存复习题"}).click();
    await panel.getByRole("alert").waitFor();
    await prompt.fill("如何判断生命周期？");
    await panel.getByRole("button",{name:"保存复习题"}).click();
    const answer = panel.getByRole("textbox",{name:"答案",exact:true});
    assert(await answer.evaluate(el => el === document.activeElement));
    await page.setViewportSize({width:320,height:568});
    await page.screenshot({path:out+"/review-item-narrow.png"});
    assert.equal(await prompt.inputValue(),"如何判断生命周期？");
    const field = await answer.boundingBox();
    const nav = await page.locator(".shell-mobile-nav").boundingBox();
    assert(field && nav && field.y >= 48 && field.y + field.height <= nav.y + 1, "the focused field stays above the bottom navigation");
    assert(await panel.evaluate(el=>el.scrollWidth <= el.clientWidth+1));
    await panel.getByRole("button",{name:"取消",exact:true}).click();
    assert(await create.evaluate(el=>el===document.activeElement));
    assert.equal(requests.slice(start).filter(r=>r.path.endsWith("/review-items")).length,1);
    assert.equal(requests.slice(from).filter(r=>r.path==="/review/due").length,1,"recording an open does not invalidate the queue");
    await page.setViewportSize(previous);
  });
 await check("a late delete or undo never closes the next record or replaces a new draft", async () => {
  await page.setViewportSize({width:1440,height:900});
  const first={...todayRecord,preview:todayRecord.content,id:"slow-first",date:"2026-11-14",title:"第一份记录"};
  const second={...todayRecord,preview:todayRecord.content,id:"slow-next",date:"2026-11-13",title:"第二份记录"};
  const title=page.getByLabel("今日记录标题",{exact:true});
  const confirm=page.getByRole("button",{name:"移入回收站",exact:true});
  const undo=page.getByRole("button",{name:"撤销删除",exact:true});
  const writes=[],details=[];
  let removed=false,release,pending,delayRead=false;
  const stall=()=>{pending=new Promise(resolve=>{release=resolve;});};
  const pattern=/\/api\/articles(?:[/?]|$)/;
  await page.route(pattern,async route=>{
   const request=route.request(),method=request.method(),url=new URL(request.url());
   const path=url.pathname.slice("/api/articles".length);
   if(method!=="GET")writes.push([method,path]);
   if(method==="DELETE"&&path==="/slow-first"){
    await pending;removed=true;return route.fulfill({status:204});
   }
   if(method==="POST"&&path==="/slow-first/restore"){
    removed=false;return route.fulfill({status:204});
   }
   const items=removed?[second]:[first,second];
   if(path==="")return route.fulfill({json:{items,total:items.length,page:1,page_size:20,has_more:false}});
   if(path==="/today"){
    if(delayRead)await pending;
    return route.fulfill({json:items.find(r=>r.date===url.searchParams.get("date"))||null});
   }
   if(path.startsWith("/slow-")){
    if(method==="GET")details.push(path);
    if(method==="PUT")Object.assign(first,request.postDataJSON());
    return route.fulfill({json:path==="/slow-first"?first:second});
   }
   return route.fallback();
  });
  await page.route("**/api/archive/2026/*",r=>r.fulfill({json:[first,second]}));
  const move=async trigger=>{
   const sent=page.waitForRequest(r=>r.method()==="DELETE"&&r.url().endsWith("/articles/slow-first"));
   await trigger();
   await confirm.click();
   await sent;
  };
  const moveToday=()=>move(async()=>{
   await page.getByRole("button",{name:"更多操作",exact:true}).click();
   await page.getByRole("menuitem",{name:"移入回收站",exact:true}).click();
  });
  try{
   stall();
   await page.goto(origin+"/history");
   await page.locator(".jr-open").first().click();
   await move(()=>page.getByRole("button",{name:"移入记录回收站",exact:true}).click());
   await page.locator(".jr-open").nth(1).click();
   await page.locator(".article-detail-header").getByText(second.title).waitFor();
   assert(await page.getByRole("button",{name:"移入记录回收站",exact:true}).isDisabled());
   release();
   await page.locator(".jr-open").nth(1).waitFor({state:"detached"});
   assert(await page.locator(".article-detail-header").getByText(second.title).isVisible());
   assert.deepEqual(details,["/slow-first","/slow-next"]);
   await undo.click();
   await page.locator(".jr-open").nth(1).waitFor();
   await page.goto(origin+"/today?date="+first.date);
   await title.waitFor();
   stall();
   await moveToday();
   await page.getByRole("button",{name:"前一天"}).click();
   const waitForTitle=value=>page.waitForFunction(t=>document.querySelector(".today-title-input")?.value===t,value);
   await waitForTitle(second.title);
   release();
   await undo.click();
   assert.equal(await title.inputValue(),second.title);
   await page.getByText("已恢复 "+first.date+" 的记录").waitFor();
   await page.goto(origin+"/today?date="+first.date);
   await waitForTitle(first.title);
   await moveToday();
   await undo.click();
   await waitForTitle(first.title);
   await title.fill("恢复后修改");
   const saved=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith("/articles/slow-first"));
   await page.keyboard.press("Control+s");
   await saved;
   assert.deepEqual(writes.at(-1),["PUT","/slow-first"]);
   await moveToday();
   await undo.waitFor();
   delayRead=true;
   stall();
   const restoring=page.waitForRequest("**/api/articles/today*");
   await undo.click();
   await restoring;
   await title.fill("正在写下一段");
   const restored=page.waitForResponse("**/api/articles/today*");
   release();
   await restored;
   await page.getByText("已恢复 "+first.date+" 的记录").last().waitFor();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await title.inputValue(),"正在写下一段");
   assert(!writes.some(([method,path])=>method==="POST"&&!path),"undo reuses the original record");
  }finally{
   release();
   await page.goto(origin+"/knowledge");
   await page.unroute(pattern);
   await page.unroute("**/api/archive/2026/*");
  }
 });
 await check("offline state explains local-only drafts",async()=>{await context.setOffline(true);await page.getByText("当前离线：",{exact:false}).waitFor();await context.setOffline(false);});
 assert.deepEqual(errors,[]);
 console.log(`All ${checks.length} optimization checks passed.`);
}catch(error){console.error(error);await page.screenshot({path:`${out}/failure.png`});await fs.writeFile(`${out}/failure-dom.txt`,await page.locator("body").innerText());process.exitCode=1;}finally{await fs.writeFile(`${out}/report.json`,JSON.stringify({checks,errors,metrics,requests,syntheticReuseEvents:events},null,2));await browser.close();}
