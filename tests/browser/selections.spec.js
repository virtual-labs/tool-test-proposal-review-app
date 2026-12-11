import {test,expect} from '@playwright/test';
async function login(page,email='ldc@example.com'){await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}
async function chooseStatus(page,values){
 const button=page.locator('button.selection-status-trigger');if(await button.getAttribute('aria-expanded')!=='true')await button.click();
 const group=page.getByRole('group',{name:'Selection Status options'});await group.getByRole('checkbox',{name:'All',exact:true}).check();
 for(const value of Array.isArray(values)?values:[values])if(value)await group.getByRole('checkbox',{name:({'Yes':'Selected','No':'Not Selected','On Hold':'On Hold','-':'Pending'})[value],exact:true}).check();
 await page.keyboard.press('Escape');await expect(button).toHaveAttribute('aria-expanded','false');
}
test('LDC submits Yes/No selections and the filtered Domain card reflects saved choices',async({page,request})=>{
 await request.post('/__test/reset?sets=true');await login(page);
 await page.getByRole('button',{name:'Start Review',exact:true}).click();
 for(const field of ['clarity','academicRelevance','pedagogicalNeed','quality','experimentDesign','jobRelevance','userExperience','overallRating'])await page.locator('#'+field).selectOption('5');
 page.once('dialog',d=>d.accept());await page.locator('#submitBtn').click();await expect(page.locator('#notice')).toContainText('submitted successfully');
 await page.getByRole('button',{name:/^Reviewed Proposals/}).click();
 await page.getByRole('button',{name:'View Review',exact:true}).click();await expect(page.locator('#viewPage p').filter({has:page.locator('strong').filter({hasText:'Selected:'})})).toHaveText('Selected:');await page.locator('#viewBackBtn').click();await page.getByRole('button',{name:/^Reviewed Proposals/}).click();
 const selected=page.getByRole('combobox',{name:'Selected for A_P1',exact:true});
 await expect(page.getByRole('columnheader',{name:'Selected',exact:true})).toHaveCount(0);await expect(page.getByRole('columnheader',{name:'Remarks',exact:true})).toHaveCount(0);
 const cards=await page.locator('#dashboardPage .stat').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));expect(cards).toHaveLength(5);expect(new Set(cards).size).toBe(1);
 const selectAll=await page.getByRole('button',{name:'Select All',exact:true}).boundingBox(),setBox=await page.getByRole('combobox',{name:'Set',exact:true}).boundingBox();expect(setBox.x).toBeGreaterThan(selectAll.x+selectAll.width);expect(Math.abs(setBox.y-selectAll.y)).toBeLessThan(8);
 await page.screenshot({path:'test-results/compact-workspace.png',fullPage:true});
 await page.locator('#selectionBtn').click();await expect(selected).toHaveValue('-');for(const name of ['Experiments','Overall Score','Justification'])await expect(page.getByRole('columnheader',{name,exact:true})).toHaveCount(0);expect((await selected.boundingBox()).width).toBeGreaterThanOrEqual(140);
 const tabs=await page.locator('#appNav button[id$="Btn"]').evaluateAll(nodes=>nodes.map(n=>n.id).filter(id=>id!=='refreshBtn'));expect(tabs.indexOf('selectionBtn')).toBeLessThan(tabs.indexOf('domainBtn'));if(tabs.includes('assistantBtn'))expect(tabs.at(-1)).toBe('assistantBtn');
 await page.locator('tbody [data-column="Remarks"] button').click();await page.getByRole('dialog').getByRole('textbox').fill('Recommended for selection');await page.getByRole('dialog').getByRole('button',{name:'Submit',exact:true}).click();await selected.selectOption('Yes');await page.getByRole('button',{name:'Save Selections',exact:true}).click();await expect(page.locator('#notice')).toContainText('Proposal selections saved');
 await expect(selected).toHaveValue('Yes');
 await page.getByRole('button',{name:'View Review',exact:true}).click();await expect(page.locator('#viewPage')).toContainText('Selected: Yes');for(const label of ['Review ID:','Reviewer:','Rank:','Rank Justification:','Selected:']){const heading=page.locator('#viewPage strong').filter({hasText:new RegExp('^'+label+'\\s*$')});await expect(heading).toHaveCount(1);expect(Number(await heading.evaluate(e=>getComputedStyle(e).fontWeight))).toBeGreaterThanOrEqual(600);}await expect(page.locator('#viewPage')).toContainText('Recommended for selection');await page.locator('#viewBackBtn').click();
 await page.locator('#summaryBtn').click();
 const summary=page.getByRole('table',{name:'Domain-wise Summary',exact:true});await expect(page.getByRole('table')).toHaveCount(1);await expect(summary.locator('tbody tr').nth(1).locator('td').nth(2)).toHaveText('1');await expect(summary.locator('tbody tr').nth(1).locator('td').nth(3)).toHaveText('4');
 await page.locator('#domainBtn').click();await page.getByRole('button',{name:/^Selected Proposals/}).click();await expect(page.getByRole('table',{name:'Proposals',exact:true})).toContainText('A_P1');
 const domainTable=page.getByRole('table',{name:'Proposals',exact:true});
 await expect(domainTable.getByRole('columnheader',{name:'Submitted on'})).toHaveCount(1);
 await expect(domainTable.locator('tbody [data-column="Experiments"]')).toHaveText('4');
 await expect(domainTable.locator('tfoot td').first()).toHaveText('4');
 await page.getByRole('button',{name:/^Reviewed Proposals/}).click();
 await expect(domainTable.locator('tbody [data-column="Selected"]')).toHaveText('Yes');
 await expect(domainTable.getByRole('combobox',{name:/Selected for/})).toHaveCount(0);
 await page.getByRole('button',{name:/^Selected Proposals/}).click();
 await domainTable.locator('tbody [data-column="Remarks"] button').click();await expect(page.getByRole('dialog')).toContainText('Recommended for selection');await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
 await expect(domainTable.getByRole('button',{name:'View Review',exact:true})).toHaveCount(0);
 const domainCards=await page.locator('#domainPage .stat').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));expect(domainCards).toHaveLength(5);expect(new Set(domainCards).size).toBe(1);
 await page.screenshot({path:'test-results/compact-domain.png',fullPage:true});
 await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('B');await expect(page.getByRole('table',{name:'Proposals',exact:true}).locator('tbody tr')).toHaveCount(0);
 await expect(domainTable.locator('tfoot td').first()).toHaveText('0');
 await page.locator('#selectionBtn').click();await expect(selected).toHaveValue('Yes');
 await page.locator('#domainBtn').click();await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('');await page.locator('#selectionBtn').click();
 for(const value of ['On Hold','-']){
  await selected.selectOption(value);await page.getByRole('button',{name:'Save Selections',exact:true}).click();await expect(page.locator('#notice')).toContainText('Proposal selections saved');
  await page.locator('#domainBtn').click();await page.getByRole('button',{name:/^Reviewed Proposals/}).click();await expect(domainTable.locator('tbody [data-column="Selected"]')).toHaveText(value);
  await page.locator('#selectionBtn').click();await expect(selected).toHaveValue(value);
 }
 await selected.selectOption('No');await page.getByRole('button',{name:'Save Selections',exact:true}).click();await expect(page.locator('#notice')).toContainText('Proposal selections saved');
 await page.locator('#domainBtn').click();await page.getByRole('button',{name:/^Selected Proposals/}).click();await expect(page.getByRole('table',{name:'Proposals',exact:true}).locator('tbody tr')).toHaveCount(0);
});

test('Admin separates selection monitoring and lists its pages in the sidebar',async({page,request})=>{
 await request.post('/__test/reset?picSummary=true');await login(page,'admin@example.com');
 await expect(page.getByRole('button',{name:/^Selected Proposals/})).toHaveCount(0);await expect(page.locator('button.selection-status-trigger')).toHaveCount(0);await expect(page.getByRole('columnheader',{name:'Selected',exact:true})).toHaveCount(0);await expect(page.getByRole('columnheader',{name:'Submitted on',exact:true})).toHaveCount(0);
 await page.setViewportSize({width:1440,height:900});const nav=await page.locator('#appNav button:not(#refreshBtn)').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y};}));expect(nav).toHaveLength(13);expect(new Set(nav.map(b=>b.x)).size).toBe(1);expect(nav.every((b,i)=>!i||b.y>nav.at(i-1).y)).toBe(true);
 await page.locator('#selectionBtn').click();const toolbar=page.locator('#adminSelectionPage .review-download-toolbar'),filterGroup=toolbar.locator('.toolbar-set-filter');if((await page.viewportSize()).width>=1100){const a=await toolbar.boundingBox(),b=await filterGroup.boundingBox();expect(Math.abs(a.x+a.width-b.x-b.width)).toBeLessThan(2);}const table=page.getByRole('table',{name:'Selection proposals',exact:true});await expect(page.locator('#adminSelectionPage .stat')).toHaveCount(4);for(const [label,bg] of [['Selected Proposals','rgb(222, 238, 226)'],['On Hold Proposals','rgb(255, 239, 194)'],['Not Selected Proposals','rgb(247, 223, 223)'],['Selection Pending Proposals','rgb(237, 228, 250)']]){const card=page.getByRole('button',{name:new RegExp('^'+label)});await expect(card).toHaveCSS('background-color',bg);await expect(card).toHaveCSS('color','rgb(0, 0, 0)');}await expect(table.locator('thead th')).toHaveText(['','S.No.','Proposal ID ↑','Proposal Name ↕','Experiments ↕','Reviewer ↕','Institute ↕','Selection Status ↕','Remarks','Action']);
 for(const [label,count] of [['Selected Proposals',3],['On Hold Proposals',1],['Not Selected Proposals',1],['Selection Pending Proposals',2]]){await page.getByRole('button',{name:new RegExp('^'+label)}).click();await expect(table.locator('tbody tr')).toHaveCount(count);}
 await expect(page.getByRole('table',{name:'Domain progress'})).toHaveCount(0);await expect(page.locator('.selection-status-filter > span')).toHaveCSS('font-weight','700');await expect(page.getByRole('combobox',{name:'Set',exact:true}).locator('..')).toHaveCSS('font-weight','700');await expect(page.getByRole('combobox',{name:'Set',exact:true})).toHaveCSS('font-weight','400');await page.locator('button.selection-status-trigger').click();await expect(page.getByRole('group',{name:'Selection Status options'}).locator('label').first()).toHaveCSS('font-weight','400');await page.keyboard.press('Escape');await chooseStatus(page,['Yes','-']);await expect(table.locator('tbody tr')).toHaveCount(5);await chooseStatus(page,'');await expect(table.locator('tbody tr')).toHaveCount(7);
 await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('B');await expect(table.locator('tbody tr')).toHaveCount(2);
 for(const select of await page.locator('#adminSelectionPage select').all()){const labels=await select.locator('option').allTextContents();expect(labels.slice(1)).toEqual(labels.slice(1).sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:'base'})));}
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/admin-selection-mobile.png',fullPage:true});
});

 test('PIC selected table has the requested columns and read-only remarks',async({page,request})=>{
 await request.post('/__test/reset?sets=true');await login(page);
 const saved=await page.evaluate(async()=>{
  const call=async(action,data)=>(await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,args:['cookie',data]})})).json();
  await call('submitReview',{proposalId:'A_P1',draftVersion:'',clarity:5,academicRelevance:5,pedagogicalNeed:5,quality:5,experimentDesign:5,jobRelevance:5,userExperience:5,overallRating:5});
  return call('saveProposalSelections',{selections:[{id:'A_P1',selected:'Yes',expectedSelected:'-',version:'',remarks:'Ready',expectedRemarks:''}]});
 });expect(saved.ok).toBe(true);
 await page.locator('#selectionBtn').click();await expect(page.locator('#selectionPage')).toContainText('A_P1');await expect(page.getByRole('columnheader',{name:'Submitted on'})).toHaveCount(0);await expect(page.getByRole('columnheader',{name:'Overall Score'})).toHaveCount(0);
 await page.locator('#roleSelector').selectOption('PIC');await page.getByRole('button',{name:/^Selected Proposals/}).click();
 const table=page.getByRole('table',{name:'Proposals',exact:true});
 expect(await table.locator('thead th').evaluateAll(nodes=>nodes.map(n=>n.dataset.column))).toEqual(['S.No.','Proposal ID','Proposal Name','Experiments','Action','Rank','Justification','Selected','Remarks','Submitted on']);
 await table.locator('tbody [data-column="Remarks"] button').click();await expect(page.getByRole('dialog')).toContainText('Ready');await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();await expect(table.getByRole('columnheader',{name:'Overall Score'})).toHaveCount(0);
 await expect(table.getByRole('textbox')).toHaveCount(0);await expect(page.getByRole('button',{name:'Save Selections'})).toHaveCount(0);
 await expect(page.locator('#selectionBtn')).toHaveCount(0);
 await expect(page.locator('#summaryBtn')).toBeVisible();await expect(page.locator('#adminFilterPanel').getByRole('combobox',{name:'Set',exact:true})).toHaveCount(0);
 await expect(page.locator('.review-download-toolbar').getByRole('combobox',{name:'Set',exact:true})).toBeVisible();
 await page.getByRole('button',{name:/^Reviewed Proposals/}).click();const status=page.locator('button.selection-status-trigger');await expect(table.locator('tbody [data-column="Selected"]')).toHaveText('Yes');
 await status.click();await expect(page.getByRole('group',{name:'Selection Status options'}).getByRole('checkbox')).toHaveCount(5);await page.keyboard.press('Escape');
 for(const value of ['No','On Hold']){await chooseStatus(page,value);await expect(table.locator('tbody tr')).toHaveCount(0);}await chooseStatus(page,'Yes');await expect(table).toContainText('A_P1');
 await page.getByRole('button',{name:/^Pending Proposals/}).click();await expect(status).toHaveCount(0);await expect(table.getByRole('columnheader',{name:'Selected',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:/^Reviewed Proposals/}).click();await table.getByRole('button',{name:'View Review',exact:true}).click();await expect(page.locator('#viewPage')).toBeVisible();
 const proposal=page.locator('#viewPage').getByRole('link',{name:'View Proposal'}),download=page.locator('#downloadViewedReview');
 for(const width of [1280,390]){await page.setViewportSize({width,height:900});const a=await proposal.boundingBox(),b=await download.boundingBox();expect(Math.abs(a.height-b.height)).toBeLessThan(2);if(width===1280)expect(Math.abs(a.y-b.y)).toBeLessThan(2);for(const property of ['font-size','padding','background-color'])expect(await download.evaluate((e,p)=>getComputedStyle(e).getPropertyValue(p),property)).toEqual(await proposal.evaluate((e,p)=>getComputedStyle(e).getPropertyValue(p),property));}
 const pdf=page.waitForEvent('download');await download.click();expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
 await page.evaluate(()=>sessionStorage.setItem('portal-view:v1:'+JSON.stringify(['ldc@example.com','PIC'])+':dashboard',JSON.stringify('summary')));await page.reload();await expect(page.locator('#picSummaryPage')).toBeVisible();await expect(page.locator('#summaryBtn')).toBeVisible();
 });


test('Admin and PIC Selection Status Pending shows reviewed proposals without a decision',async({page,request})=>{
 for(const role of ['Admin','PIC']){
  await request.post('/__test/reset?picSummary=true');await login(page,role==='Admin'?'admin@example.com':'ldc@example.com');if(role==='PIC')await page.locator('#roleSelector').selectOption('PIC');else await page.locator('#selectionBtn').click();
  const status=page.locator('button.selection-status-trigger'),table=page.getByRole('table',{name:role==='Admin'?'Selection proposals':'Proposals',exact:true});await chooseStatus(page,'-');
  await expect(table.locator('tbody [data-column="Proposal ID"]')).toHaveText(role==='Admin'?['A_5','A_6']:['A_6']);
  await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('B');await expect(table.locator('tbody tr')).toHaveCount(0);await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('A');await expect(table).toContainText('A_6');
  await chooseStatus(page,['Yes','-']);await expect(status).toHaveAttribute('data-value','-|Yes');await expect(table).toContainText('A_1');await expect(table).toContainText('A_2');await expect(table).toContainText('A_6');await expect(table).not.toContainText('B_3');await chooseStatus(page,'Yes');await expect(table).not.toContainText('A_6');await chooseStatus(page,'-');await page.locator('#refreshBtn').click();await expect(status).toHaveAttribute('data-value',role==='Admin'?'Yes':'');if(role==='Admin')await page.locator('#reviewerDashboardBtn').click();const progress=page.getByRole('table',{name:'Reviewer progress',exact:true});await expect(progress.getByRole('columnheader',{name:'Selection Pending'})).toHaveCount(1);await expect(progress.locator('tfoot td').last()).toHaveText('1');await expect(progress.locator('tfoot td').last()).toHaveCSS('border-top-width','2px');await expect(progress.locator('tfoot td').last()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await page.locator('#logoutBtn').click();
 }
});


test('Selection Status dropdown supports checkboxes, keyboard and outside dismissal',async({page,request})=>{
 await request.post('/__test/reset?picSummary=true');await login(page,'admin@example.com');await page.locator('#selectionBtn').click();const trigger=page.locator('button.selection-status-trigger');await expect(trigger).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(trigger).toHaveCSS('color','rgb(28, 43, 64)');await expect(trigger).toHaveCSS('border-color','rgb(174, 185, 200)');await trigger.click();const group=page.getByRole('group',{name:'Selection Status options'});
 await group.getByRole('checkbox',{name:'Selected',exact:true}).check();await expect(trigger).toHaveAttribute('aria-expanded','true');await group.getByRole('checkbox',{name:'Pending',exact:true}).check();await expect(trigger).toHaveText('Pending, Selected ▾');await group.getByRole('checkbox',{name:'Selected',exact:true}).uncheck();await expect(trigger).toHaveText('Pending ▾');
 await page.keyboard.press('Escape');await expect(trigger).toBeFocused();await trigger.press('Enter');await expect(group).toBeVisible();await page.locator('#adminSelectionPage h2').click();await expect(group).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await trigger.click();await expect(group).toBeVisible();const bounds=await group.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(390);await page.screenshot({path:'test-results/selection-status-checkbox-dropdown-mobile.png',fullPage:true});
});


test('Admin ranked table has a select-all checkbox only in the ranked Select heading',async({page,request})=>{
 await request.post('/__test/reset');await login(page,'admin@example.com');
 await page.route('**/api',async route=>{if(route.request().postDataJSON()?.action!=='getAdminRankings')return route.continue();return route.fulfill({json:{ok:true,result:{rows:[{id:'A_P1',name:'One',rank:1,downloadable:true},{id:'A_P2',name:'Two',rank:2,downloadable:true},{id:'P3',name:'Three',rank:3,downloadable:false}],unrankedRows:[],filterOptions:{}}}});});
 await page.locator('#rankingBtn').click();for(const name of ['Overall Rating','Last Updated'])await expect(page.getByRole('columnheader',{name,exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'View Proposal',exact:true})).toHaveCount(0);const table=page.getByRole('table',{name:'Rank monitoring',exact:true}),all=table.getByRole('checkbox',{name:'Select all reviews in this list',exact:true});await expect(all).not.toBeChecked();await all.check();for(const id of ['A_P1','A_P2'])await expect(table.getByRole('checkbox',{name:'Select review '+id,exact:true})).toBeChecked();await expect(table.getByRole('checkbox',{name:'Select review P3',exact:true})).toHaveCount(0);
 await table.getByRole('checkbox',{name:'Select review A_P1',exact:true}).uncheck();await expect(all).not.toBeChecked();await all.check();await all.uncheck();for(const id of ['A_P1','A_P2'])await expect(table.getByRole('checkbox',{name:'Select review '+id,exact:true})).not.toBeChecked();
 await page.getByRole('button',{name:/^Unranked Proposals/}).click();await expect(all).toHaveCount(0);await expect(table.getByRole('columnheader',{name:'Select',exact:true})).toHaveCount(1);
});


test('Admin Selection Dashboard downloads only eligible visible reviews',async({page,request})=>{
 await request.post('/__test/reset?picSummary=true');await login(page,'admin@example.com');await page.locator('#selectionBtn').click();const table=page.getByRole('table',{name:'Selection proposals',exact:true}),download=page.getByRole('button',{name:'Download Selected Reviews',exact:true}),all=table.getByRole('checkbox',{name:'Select all reviews in this list',exact:true});await expect(download).toBeDisabled();await all.check();await expect(table.locator('tbody input:checked')).toHaveCount(3);await page.getByRole('button',{name:'Clear',exact:true}).click();await expect(all).not.toBeChecked();
 await table.getByRole('checkbox',{name:'Select review A_1',exact:true}).check();await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('B');await expect(download).toBeDisabled();await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('A');await expect(download).toBeEnabled();const file=page.waitForEvent('download');await download.click();expect((await file).suggestedFilename()).toMatch(/\.pdf$/);await expect(download).toBeDisabled();
 await page.getByRole('button',{name:/^Selection Pending Proposals/}).click();await expect(table.getByRole('checkbox',{name:'Select review A_5',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Select All',exact:true}).click();await expect(table.locator('tbody input:checked')).toHaveCount(1);await expect(table.getByRole('checkbox',{name:'Select review A_6',exact:true})).toBeChecked();
});


test('Admin Selection Dashboard opens completed reviews and returns to its active card',async({page,request})=>{
 await request.post('/__test/reset?picSummary=true');await login(page,'admin@example.com');await page.locator('#selectionBtn').click();const table=page.getByRole('table',{name:'Selection proposals',exact:true});await expect(table.getByRole('columnheader',{name:'Action',exact:true})).toHaveCount(1);
 await table.locator('tbody tr').filter({has:page.getByRole('checkbox',{name:'Select review A_1',exact:true})}).getByRole('button',{name:'View Review',exact:true}).click();await expect(page.locator('#viewPage')).toBeVisible();await page.locator('#viewBackBtn').click();await expect(page.locator('#adminSelectionPage')).toBeVisible();
 await page.getByRole('button',{name:/^Selection Pending Proposals/}).click();await expect(table.locator('tbody tr').filter({hasText:'A_5'}).getByRole('button',{name:'View Review',exact:true})).toHaveCount(0);await expect(table.locator('tbody tr').filter({hasText:'A_6'}).getByRole('button',{name:'View Review',exact:true})).toBeVisible();await table.locator('tbody tr').filter({hasText:'A_6'}).getByRole('button',{name:'View Review',exact:true}).click();await expect(page.locator('#viewPage')).toBeVisible();await page.locator('#viewBackBtn').click();await expect(page.getByRole('button',{name:/^Selection Pending Proposals/})).toHaveAttribute('aria-pressed','true');
});
