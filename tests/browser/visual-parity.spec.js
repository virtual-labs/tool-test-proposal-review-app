import {test,expect} from '@playwright/test';
async function login(page,email){await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}
test('VLabs theme (Palette A) and the top bar, sidebar and footer on every role screen at desktop and mobile widths',async({page,request})=>{
 test.setTimeout(180000);
 await request.post('/__test/reset');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await page.goto('/');await expect(page.locator('#loginCard')).toBeVisible();
  // Theme tokens: navy text on the page grey, a navy top bar and footer, a saffron primary action.
  await expect(page.locator('body')).toHaveCSS('color','rgb(28, 43, 64)');
  await expect(page.locator('body')).toHaveCSS('background-color','rgb(247, 248, 250)');
  await expect(page.locator('#appHeader')).toHaveCSS('background-color','rgb(28, 43, 64)');
  await expect(page.locator('#appFooter')).toHaveCSS('background-color','rgb(28, 43, 64)');
  await expect(page.locator('#sendBtn')).toHaveCSS('background-color','rgb(232, 147, 10)');
  await page.screenshot({path:`test-results/ui-login-${width}.png`,fullPage:true});
  for(const [email,role] of [['ldc@example.com','ldc'],['admin@example.com','admin'],['assistant@example.com','assistant']]){
   await request.post('/__test/clear-limits');await login(page,email);await page.locator(role==='admin'?'#adminBtn':'#workspaceBtn').click();
   if(width===390)expect((await page.locator('#appHeader .brand-copy').boundingBox()).width).toBeGreaterThan(200);
   await expect(page.locator('#appNav button[aria-current="page"]')).toHaveCSS('background-color','rgb(255, 246, 232)');
   await expect(page.locator('#appNav .nav-section').first()).toHaveText('Proposal Review');
   for(const nav of await page.locator('#appNav button:not(#refreshBtn)').all()){
    await nav.click();await expect(page.getByRole('status').filter({hasText:/Loading/})).toHaveCount(0);
    const id=await nav.getAttribute('id');await page.screenshot({path:`test-results/ui-${role}-${id}-${width}.png`,fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   }
   if(role==='ldc'){
    await page.locator('#workspaceBtn').click();await page.getByRole('button',{name:'Start Review',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Proposal Review Form'})).toBeVisible();await page.screenshot({path:`test-results/ui-form-${width}.png`,fullPage:true});await page.locator('#backBtn').click();
    await page.locator('#roleSelector').selectOption('PIC');await page.locator('#adminBtn').click();await expect(page.locator('#adminTitle')).toHaveText('PIC Dashboard');await page.screenshot({path:`test-results/ui-pic-${width}.png`,fullPage:true});await page.locator('#rankingBtn').click();await expect(page.locator('#adminRankingArea')).toBeVisible();await page.screenshot({path:`test-results/ui-pic-ranks-${width}.png`,fullPage:true});
   }
   await page.locator('#logoutBtn').click();await expect(page.locator('#loginCard')).toBeVisible();
  }
 }
});
