import {test,expect} from '@playwright/test';
async function login(page,email){await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}
test('all roles can view both summary tables and filter by set on desktop and mobile',async({page,request})=>{
 for(const [email,role] of [['ldc@example.com','LDC'],['ldc@example.com','PIC'],['assistant@example.com','Assistant Reviewer']]){
  await request.post('/__test/reset?sets=true');await login(page,email);
  if(role==='PIC')await page.locator('#roleSelector').selectOption('PIC');
  if(role==='PIC'){await page.locator('#summaryBtn').click();await expect(page.locator('#picSummaryPage')).toBeVisible();continue;}
  await page.locator('#summaryBtn').click();
  if(role==='LDC'){
   const table=page.getByRole('table',{name:'Domain-wise Summary',exact:true});await expect(page.getByRole('table')).toHaveCount(1);
   await expect(table.locator('thead th')).toHaveText(['Domain','Status','Proposals','Experiments']);await expect(table.locator('tbody tr')).toHaveCount(5);await expect(table.locator('tbody tr').first().locator('td').nth(2)).toHaveText('2');
   await expect(table.locator('tbody tr').last()).toContainText('Selection Pending');await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('A');await expect(table.locator('tbody tr').first().locator('td').nth(2)).toHaveText('1');
   await page.locator('#logoutBtn').click();continue;
  }
  const domain=page.getByRole('table',{name:'Domain-wise Summary'}),institutes=page.getByRole('table',{name:'Institute-wise Summary'});
  await expect(page.getByRole('combobox',{name:'Set',exact:true})).toHaveCount(2);
  for(const heading of await page.locator('.summary-table-heading').all()){
    const title=await heading.locator('h2').boundingBox(),filter=await heading.getByRole('combobox').boundingBox();expect(filter.x).toBeGreaterThan(title.x+title.width);expect(Math.abs(filter.y-title.y)).toBeLessThan(12);
  }

  for(const width of [2124,1280,390]){
   await page.setViewportSize({width,height:900});
   for(const table of [domain,institutes]){
    const headers=await table.locator('thead .sort-column').evaluateAll(buttons=>buttons.map(button=>{
     const label=button.querySelector('.summary-header-label'),style=getComputedStyle(button),lineHeight=parseFloat(style.lineHeight),bounds=button.getBoundingClientRect(),cell=button.closest('th').getBoundingClientRect();
     return {fits:bounds.width<=cell.width,lines:label?label.getBoundingClientRect().height/lineHeight:1,wholeWords:!label||[...label.children].every(span=>span.scrollWidth<=span.clientWidth),arrowHeight:button.querySelector('.sort-indicator').getBoundingClientRect().height,lineHeight};
    }));
    for(const header of headers){expect(header.fits).toBe(true);expect(header.lines).toBeLessThanOrEqual(2.1);expect(header.wholeWords).toBe(true);expect(header.arrowHeight).toBeLessThanOrEqual(header.lineHeight+1);}
   }
   if(role==='LDC')await page.screenshot({path:'test-results/ldc-summary-headers-'+width+'.png',fullPage:true});
  }
  await page.setViewportSize({width:1280,height:900});
  await page.screenshot({path:'test-results/compact-summary.png',fullPage:true});
  await expect(domain.locator('tbody tr')).toHaveCount(1);await expect(institutes.locator('tbody tr')).toHaveCount(2);
  await expect(domain).toContainText('incomplete: 1');
  for(const table of [domain,institutes]){
    await expect(table.getByRole('columnheader',{name:/^Selected Experiments/})).toHaveCount(1);
    await expect(table.locator('tfoot th')).toHaveText('Total');
    await expect(table.locator('tfoot td')).toHaveText(['2','4 (incomplete: 1 lab(s) missing a valid count)','0','2','0','0','0','0','0','0']);
    await table.getByRole('button',{name:/^Proposals/}).click();
    await expect(table.locator('tfoot tr')).toHaveCount(1);
  }
  const domainSet=page.getByRole('combobox',{name:'Set',exact:true}).first(),instituteSet=page.getByRole('combobox',{name:'Set',exact:true}).last();
  await domainSet.selectOption('A');await expect(domain.locator('tfoot td')).toHaveText(['1','4','0','1','0','0','0','0','0','0']);await expect(instituteSet).toHaveValue('');await expect(institutes.locator('tbody tr')).toHaveCount(2);await expect(institutes.locator('tfoot td').first()).toHaveText('2');
  await instituteSet.selectOption('B');await expect(institutes.locator('tfoot td').first()).toHaveText('1');await expect(institutes).toContainText('incomplete: 1');await expect(domainSet).toHaveValue('A');await expect(domain).not.toContainText('incomplete:');
  for(const reload of [async()=>page.locator('#refreshBtn').click(),async()=>page.reload()]){await domainSet.selectOption('A');await instituteSet.selectOption('B');await reload();await expect(domainSet).toHaveValue('');await expect(instituteSet).toHaveValue('');await expect(domain.locator('tfoot td').first()).toHaveText('2');await expect(institutes.locator('tfoot td').first()).toHaveText('2');}
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.setViewportSize({width:1280,height:900});
  await page.locator('#logoutBtn').click();
 }
});


test('Admin has separate domain and institute summaries with proposal and experiment tables',async({page,request})=>{
 await request.post('/__test/reset?sets=true');await login(page,'admin@example.com');
 await expect(page.locator('#summaryBtn')).toHaveCount(0);
 for(const [button,label,groups] of [['domainSummaryBtn','Domain',1],['instituteSummaryBtn','Institute',2]]){
  await page.locator('#'+button).click();
  const proposals=page.getByRole('table',{name:label+' Summary — Proposals',exact:true});
  const experiments=page.getByRole('table',{name:label+' Summary — Experiments',exact:true});
  await expect(page.getByRole('table')).toHaveCount(2);
  await expect(proposals.locator('thead th')).toHaveText([label+' ↕','Total Proposals ↕','Selected ↕','Not Selected ↕','On Hold ↕','Selection Pending ↕']);
  await expect(experiments.locator('thead th')).toHaveText([label+' ↕','Total Experiments ↕','Selected ↕','Not Selected ↕','On Hold ↕','Selection Pending ↕']);
  await expect(proposals.locator('tbody tr')).toHaveCount(groups);
  await expect(proposals.locator('tfoot td')).toHaveText(['2','0','0','0','2']);
  await expect(experiments.locator('tfoot td')).toHaveText(['4 (incomplete: 1 proposal(s) missing a valid count)','0','0','0','4 (incomplete: 1 proposal(s) missing a valid count)']);
  const proposalRegion=proposals.locator('xpath=ancestor::section[1]'),experimentRegion=experiments.locator('xpath=ancestor::section[1]');
  const filter=proposalRegion.getByRole('combobox',{name:'Set',exact:true}),experimentFilter=experimentRegion.getByRole('combobox',{name:'Set',exact:true});await expect(page.getByRole('combobox',{name:'Set',exact:true})).toHaveCount(2);await filter.selectOption('A');
  await expect(proposals.locator('tfoot td')).toHaveText(['1','0','0','0','1']);await expect(experimentFilter).toHaveValue('');await expect(experiments).toContainText('incomplete: 1');
  await experimentFilter.selectOption('B');await expect(experiments.locator('tfoot td').first()).toContainText('0');await expect(filter).toHaveValue('A');await expect(proposals.locator('tfoot td').first()).toHaveText('1');
  await filter.selectOption('B');await expect(proposals.locator('tfoot td')).toHaveText(['1','0','0','0','1']);await expect(experiments).toContainText('incomplete: 1');
  await page.locator('#refreshBtn').click();await expect(filter).toHaveValue('');await expect(experimentFilter).toHaveValue('');await expect(proposals.locator('tfoot td').first()).toHaveText('2');
  await page.reload();await expect(proposals).toBeVisible();
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/admin-'+label.toLowerCase()+'-summary-mobile.png',fullPage:true});await page.setViewportSize({width:1280,height:900});
 }
});


test('LDC summary contains only the signed-in domain with PIC-style rows',async({page,request})=>{
 await request.post('/__test/reset?picSummary=true');await login(page,'ldc@example.com');await page.locator('#summaryBtn').click();
 const table=page.getByRole('table',{name:'Domain-wise Summary',exact:true});await expect(page.getByRole('table')).toHaveCount(1);await expect(table.locator('tbody tr')).toHaveCount(5);await expect(table.locator('tbody tr').first().locator('td')).toHaveText(['CSE','Submitted','5','119 (incomplete: 1 proposal(s) missing a valid count)']);await expect(table).not.toContainText('ECE');
 await expect(table.locator('tbody tr').nth(1).locator('td').nth(2)).toHaveText('3');await page.getByRole('combobox',{name:'Set',exact:true}).selectOption('B');await expect(table.locator('tbody tr')).toHaveCount(0);await page.locator('#refreshBtn').click();await expect(table.locator('tbody tr')).toHaveCount(5);
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/ldc-domain-summary-mobile.png',fullPage:true});
});


test('PIC LDC and Admin summaries use consistent accessible status colors and bold submitted counts',async({page,request})=>{
 const colors=[['submitted','rgb(239, 246, 255)','rgb(30, 64, 175)'],['selected','rgb(240, 253, 244)','rgb(22, 101, 52)'],['on-hold','rgb(255, 251, 235)','rgb(146, 64, 14)'],['not-selected','rgb(254, 242, 242)','rgb(153, 27, 27)'],['selection-pending','rgb(245, 243, 255)','rgb(91, 33, 182)']];
 for(const role of ['LDC','PIC','Admin']){
  await request.post('/__test/reset?picSummary=true');await login(page,role==='Admin'?'admin@example.com':'ldc@example.com');if(role==='PIC')await page.locator('#roleSelector').selectOption('PIC');
  for(const button of role==='Admin'?['domainSummaryBtn','instituteSummaryBtn']:['summaryBtn']){
   await page.locator('#'+button).click();await expect(page.locator('tbody .summary-status--submitted, tbody tr.summary-status--submitted').first()).toBeVisible();
   for(const [status,_bg,fg] of colors){
    const cell=page.locator('tbody td.summary-status--'+status+', tbody tr.summary-status--'+status+' td[data-column="Proposals"]').first();
    await expect(cell).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(cell.locator('.summary-value')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(cell).toHaveCSS('color',fg);if(status==='submitted')await expect(cell).toHaveCSS('font-weight','700');
   }
   if(role==='Admin'){await expect(page.locator('tfoot td.summary-status--submitted .summary-value').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(page.locator('thead th.summary-status--selected .sort-column').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');}
   for(const width of [1280,390]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/summary-colors-'+role+'-'+button+'-'+width+'.png',fullPage:true});}
  }
  await page.setViewportSize({width:1280,height:900});await page.locator('#logoutBtn').click();
 }
});
