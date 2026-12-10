import {test,expect} from '@playwright/test';

test.beforeEach(async({request})=>{await request.post('/__test/reset');});
async function login(page,email){
 await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();
 const {code}=await (await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();
}
async function submitReview(page){
 await page.getByRole('button',{name:'Start Review',exact:true}).click();
 for(const field of ['clarity','academicRelevance','pedagogicalNeed','quality','experimentDesign','jobRelevance','userExperience','overallRating'])await page.locator('#'+field).selectOption('5');
 page.once('dialog',d=>d.accept());await page.locator('#submitBtn').click();await expect(page.locator('#notice')).toContainText('submitted successfully');
}
async function openJustification(page,label='Add'){
 await page.getByRole('table',{name:'Submitted proposals and rankings',exact:true}).getByRole('button',{name:label,exact:true}).click();return page.getByRole('dialog');
}

test('Help, role guides, Admin filters/progress and directory columns match requested behavior',async({page})=>{
 await page.goto('/');const helpButton=page.getByRole('button',{name:'Help',exact:true});await helpButton.click();const dialog=page.getByRole('dialog');await expect(dialog.locator('li')).toHaveCount(7);await expect(dialog).toContainText('Verification email not received');await expect(dialog).toContainText('Portal invalid response');await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(helpButton).toBeFocused();
 await login(page,'admin@example.com');await expect(page.getByRole('table',{name:'Reviewer progress',exact:true})).toHaveCount(0);await expect(page.locator('#proposalDashboardBtn')).toHaveCount(0);await page.locator('#reviewerDashboardBtn').click();await expect(page.getByRole('table',{name:'Reviewer progress',exact:true})).toBeVisible();await expect(page.locator('#adminPage').getByRole('combobox',{name:'Status',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:/Saved Draft Proposals/})).toHaveCount(0);
 const progress=page.getByRole('table',{name:'Reviewer progress',exact:true});await expect(progress.locator('tbody')).not.toContainText('Admin');await expect(progress.locator('tbody')).not.toContainText('Assistant');await expect(progress.locator('th[data-column="On Hold"]')).toBeVisible();await expect(progress.locator('thead th').last()).toHaveText(/Selection Pending/);
 await page.getByRole('button',{name:'Administrator User Guide',exact:true}).click();await expect(dialog).toHaveAccessibleName('Administrator User Guide');await expect(dialog).toContainText('Reviewer Dashboard');await expect(dialog).toContainText('User Dashboard');await expect(dialog).not.toContainText('Saved Draft Proposals');await page.keyboard.press('Escape');
 await page.locator('#usersBtn').click();await expect(page.getByRole('table',{name:'Users & roles',exact:true}).locator('th').first()).toHaveText('S.No.');
 await page.locator('#rankingBtn').click();const ranks=page.getByRole('table',{name:'Rank monitoring',exact:true});await expect(ranks.locator('th[data-column="Overall Rating"]')).toHaveCount(0);await expect(page.locator('#rankingPage .stats strong')).toHaveText(['0 / 0','0 / 0']);await expect(page.locator('#rankingPage .stats')).toContainText('Count / Total Proposals');
});

test('PIC hides draft controls and includes drafts when filtering pending; guide agrees',async({page})=>{
 await login(page,'ldc@example.com');await page.getByRole('button',{name:'Start Review',exact:true}).click();await page.locator('#clarity').selectOption('4');page.once('dialog',d=>d.accept());await page.locator('#saveDraftBtn').click();await expect(page.locator('#notice')).toContainText('Draft saved');
 await page.locator('#roleSelector').selectOption('PIC');await expect(page.locator('#adminTitle')).toHaveText('PIC Dashboard');
 const cards=await page.locator('#adminPage .stats').boundingBox(),filters=await page.locator('#adminFilterPanel').boundingBox();expect(cards.y+cards.height).toBeLessThan(filters.y);
 await expect(page.locator('#adminFilterPanel')).toContainText('Use Domain, Status and Set to narrow the proposals shown for your institute.');await expect(page.getByRole('button',{name:/Saved Draft Proposals/})).toHaveCount(0);await expect(page.getByRole('combobox',{name:'Status',exact:true}).locator('option')).toHaveText(['All statuses','Pending','Reviewed']);
 await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('pending');await page.getByRole('button',{name:/^Pending Proposals/}).click();await expect(page.getByRole('table',{name:'Proposals',exact:true})).toContainText('Test Lab');
 await page.getByRole('button',{name:'PIC User Guide',exact:true}).click();await expect(page.getByRole('dialog')).not.toContainText('Saved Draft Proposals');await page.keyboard.press('Escape');
 await page.locator('#rankingBtn').click();await expect(page.getByRole('table',{name:'Rank monitoring',exact:true}).locator('th[data-column="Overall Rating"]')).toBeVisible();await expect(page.locator('#rankingPage option[value=draft]')).toHaveCount(0);
 await expect(page.locator('#adminRankingArea h2')).toHaveText('Reviewer Rankings');
 const rankCards=await page.locator('#adminRankingArea .stats').boundingBox(),rankFilters=await page.locator('#rankFilterPanel').boundingBox();expect(rankCards.y+rankCards.height).toBeLessThan(rankFilters.y);
 await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('pending');await expect(page.locator('#rankingPage .stats strong')).toHaveText(['0 / 0','0 / 0']);
 await page.getByRole('button',{name:'Clear filters',exact:true}).click();await expect(page.getByRole('combobox',{name:'Status',exact:true})).toHaveValue('');
});

test('justification stages, cancels, saves, persists, displays read-only and can be removed with all ranks',async({page})=>{
 await login(page,'ldc@example.com');await submitReview(page);await page.locator('#rankingBtn').click();await expect(page.locator('#rankingEditor')).toBeVisible();
 let saves=0;page.on('request',r=>{if(r.url().endsWith('/api')&&r.postDataJSON()?.action==='saveRankings')saves++;});
 let dialog=await openJustification(page);await dialog.getByRole('textbox').fill('Discard this');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.locator('#rankingEditor').getByRole('button',{name:'Add',exact:true})).toBeVisible();expect(saves).toBe(0);
 dialog=await openJustification(page);await dialog.getByRole('textbox').fill('Academic value <script>text only</script>');await dialog.getByRole('button',{name:'Submit',exact:true}).click();expect(saves).toBe(0);await expect(page.locator('#rankingEditor textarea')).toHaveCount(0);await expect(page.locator('#rankingEditor')).not.toContainText('Academic value');
 await page.getByRole('combobox',{name:'Rank for Test Lab',exact:true}).selectOption('1');await page.locator('#submitRanksBottom').click();await expect(page.getByText('Your rankings have been saved.',{exact:true})).toBeVisible();expect(saves).toBe(1);
 await page.locator('#refreshBtn').click();await expect(page.locator('#rankingEditor').getByRole('button',{name:'View/Edit',exact:true})).toBeVisible();dialog=await openJustification(page,'View/Edit');await expect(dialog.getByRole('textbox')).toHaveValue('Academic value <script>text only</script>');await page.keyboard.press('Escape');
 await page.locator('#workspaceBtn').click();await page.getByRole('button',{name:/^Reviewed Proposals/}).click();await page.getByRole('table',{name:'Proposals',exact:true}).getByRole('button',{name:'View Review',exact:true}).click();await expect(page.locator('#viewPage')).toContainText('Academic value <script>text only</script>');await expect(page.locator('#viewPage').getByRole('textbox')).toHaveCount(0);await page.locator('#viewBackBtn').click();
 await page.locator('#roleSelector').selectOption('PIC');await page.locator('#rankingBtn').click();await expect(page.locator('#rankingPage .stats strong')).toHaveText(['1 / 1','0 / 1']);await expect(page.getByRole('table',{name:'Rank monitoring',exact:true}).locator('td[data-column=Reviewer]')).toHaveText('Reviewer');await page.getByRole('table',{name:'Rank monitoring',exact:true}).getByRole('button',{name:'View',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Academic value');await page.keyboard.press('Escape');
 await page.locator('#logoutBtn').click();await login(page,'admin@example.com');await page.locator('#rankingBtn').click();const monitor=page.getByRole('table',{name:'Rank monitoring',exact:true});await expect(monitor.locator('td[data-column="Overall Rating"]')).toHaveCount(0);await monitor.getByRole('button',{name:'View',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Academic value');await page.keyboard.press('Escape');
 await page.locator('#logoutBtn').click();
 // Expire the test-only cooldown before signing back in; production limits remain unchanged.
 await page.request.post('/__test/clear-limits');await login(page,'ldc@example.com');await page.locator('#rankingBtn').click();dialog=await openJustification(page,'View/Edit');await dialog.getByRole('textbox').fill('');await dialog.getByRole('button',{name:'Submit',exact:true}).click();await page.getByRole('combobox',{name:'Rank for Test Lab',exact:true}).selectOption('');await page.locator('#submitRanksBottom').click();await expect(page.getByText('Your rankings have been saved.',{exact:true})).toBeVisible();await page.locator('#refreshBtn').click();await expect(page.getByRole('combobox',{name:'Rank for Test Lab',exact:true})).toHaveValue('');await expect(page.locator('#rankingEditor').getByRole('button',{name:'Add',exact:true})).toBeVisible();
});

test('ranking default/sort order, guidelines, serial numbers, toolbar alignment and mobile scrolling',async({page})=>{
 await page.setViewportSize({width:1200,height:900});await login(page,'ldc@example.com');
 await page.route('**/api',async route=>{if(route.request().postDataJSON()?.action!=='getRankingData')return route.continue();await route.fulfill({json:{ok:true,result:{version:'audit',proposalSetVersion:'audit',saved:[{id:'A_P2',rank:1},{id:'P4',rank:2}],rankLimit:4,proposals:[{id:'P3',name:'Third',overallScore:30},{id:'P4',name:'Fourth',overallScore:25},{id:'A_P1',name:'First',overallScore:20},{id:'A_P2',name:'Second',overallScore:40}]}}});});
 await page.locator('#rankingBtn').click();const table=page.getByRole('table',{name:'Submitted proposals and rankings',exact:true});const ids=table.locator('tbody td[data-column="Proposal ID"]');await expect(ids).toHaveText(['A_P1','P3','A_P2','P4']);await expect(table.locator('th')).toHaveText(['Select','S.No.','Proposal ID ↕','Proposal Name ↕','Proposal Document','Proposal Review','Overall Score (out of 42) ↕','Rank ↑','Justification']);await expect(table.locator('tbody td[data-column="S.No."]')).toHaveText(['1','2','3','4']);await table.getByRole('button',{name:'Rank',exact:true}).click();await expect(ids).toHaveText(['P4','A_P2','A_P1','P3']);await table.getByRole('button',{name:'Rank',exact:true}).click();await expect(ids).toHaveText(['A_P1','P3','A_P2','P4']);
 const generate=await page.locator('#autoRankProposalsBtn').boundingBox(),guide=await page.locator('#rankingGuidelinesBtn').boundingBox(),clear=await page.getByRole('button',{name:'Clear',exact:true}).boundingBox();const set=await page.locator('#rankingToolbar').getByRole('combobox',{name:'Set',exact:true}).boundingBox();expect(set.x).toBeGreaterThan(generate.x+generate.width);expect(Math.abs(set.x+set.width-guide.x-guide.width)).toBeLessThan(2);expect(Math.abs(generate.y-clear.y)).toBeLessThan(2);
 await page.locator('#rankingGuidelinesBtn').click();const dialog=page.getByRole('dialog');await expect(dialog.locator('li')).toHaveCount(7);await expect(dialog).toContainText('maximum of 42');await expect(dialog).toContainText('Save your rank and justification changes before refreshing');await expect(dialog.locator('.guideline-button-name').first()).toHaveCSS('color','rgb(180, 35, 24)');await expect(dialog.locator('.guideline-button-name').first()).toHaveCSS('font-style','italic');await expect(dialog.locator('em:not(.guideline-button-name)').first()).toHaveCSS('color','rgb(23, 92, 211)');await page.keyboard.press('Escape');await expect(page.locator('#rankingGuidelinesBtn')).toBeFocused();
 await page.locator('#rankingEditor').evaluate(e=>e.scrollLeft=200);const after=await page.locator('#autoRankProposalsBtn').boundingBox();expect(after.x).toBe(generate.x);await page.locator('#rankingEditor').evaluate(e=>e.scrollLeft=0);await page.screenshot({path:'test-results/parity-ranking-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await page.locator('#rankingEditor').evaluate(e=>e.scrollWidth>e.clientWidth)).toBe(true);await page.locator('#rankingGuidelinesBtn').click();await expect(dialog).toBeVisible();expect(await dialog.evaluate(e=>e.scrollTop)).toBe(0);expect(await dialog.evaluate(e=>e.getBoundingClientRect().width<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/parity-ranking-mobile.png',fullPage:true});
});

test('role guides group dashboards into headings and card bullets on desktop and mobile',async({page,request})=>{
 for(const [email,role,heading,card] of [['ldc@example.com','LDC','My Workspace','Saved Draft Proposals'],['assistant@example.com','Assistant Reviewer','My Workspace','Submitted to LDC'],['admin@example.com','Administrator','Selection Dashboard','Selected Proposals'],['ldc@example.com','PIC','PIC Dashboard','Pending Proposals']]){
  await request.post('/__test/reset');await login(page,email);if(role==='PIC')await page.locator('#roleSelector').selectOption('PIC');
  await page.getByRole('button',{name:role+' User Guide',exact:true}).click();const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('heading',{name:heading,exact:true})).toBeVisible();await expect(dialog.locator('section').filter({has:page.getByRole('heading',{name:heading,exact:true})}).locator('li em').filter({hasText:new RegExp("^"+card+"$")})).toHaveCount(1);
  const summary=dialog.getByRole('region',{name:'Summary Dashboard',exact:true});
  if(role==='LDC'){
   await expect(summary).toContainText('only your configured domain');await expect(summary).toContainText('Selection Pending');await expect(summary.locator('ul > li')).toHaveCount(3);
  }else if(role==='PIC'){
   await expect(summary).toContainText('Institute Summary');await expect(summary).toContainText('Other institutes are excluded');await expect(summary.locator('ul > li')).toHaveCount(5);
  }else if(role==='Administrator'){
   await expect(summary).toHaveCount(0);const adminSummary=dialog.getByRole('region',{name:'Domain Summary and Institute Summary',exact:true});await expect(adminSummary).toContainText('separate Proposals and Experiments tables');await expect(adminSummary.locator('ul > li')).toHaveCount(4);
  }else{
   await expect(summary).toContainText('Each filter works independently');await expect(summary.locator('ul > li')).toHaveCount(5);
  }
  await expect(dialog.locator('h3 em').first()).toHaveCSS('font-style','italic');await expect(dialog).not.toContainText('Press Esc to close this guide.');
  const titleBox=await dialog.locator('.dialog-guide-title h2').boundingBox(),closeBox=await dialog.getByRole('button',{name:'Close user guide',exact:true}).boundingBox();expect(Math.abs(titleBox.y+titleBox.height/2-closeBox.y-closeBox.height/2)).toBeLessThan(2);
  await dialog.evaluate(e=>{e.scrollTop=e.scrollHeight;});const close=dialog.getByRole('button',{name:'Close user guide',exact:true});await expect(close).toBeInViewport();await close.click();await expect(dialog).toHaveCount(0);await expect(page.getByRole('button',{name:role+' User Guide',exact:true})).toBeFocused();await page.getByRole('button',{name:role+' User Guide',exact:true}).click();
  await page.setViewportSize({width:390,height:844});expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await page.setViewportSize({width:1280,height:900});await page.locator('#logoutBtn').click();
 }
});
