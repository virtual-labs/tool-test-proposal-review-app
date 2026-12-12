import {test,expect} from '@playwright/test';
async function login(page,email){await page.request.post('/__test/clear-limits');await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}

test('the sidebar is a tree of modules with their page groups, and a module can be collapsed',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'admin@example.com');await page.setViewportSize({width:1440,height:900});
 await expect(page.locator('#appNav .nav-section')).toHaveText(['Proposal Review','Development Tracking','Admin']);
 const review=page.locator('#appNav .nav-module').first();
 await expect(review.locator('.nav-group-label')).toHaveText(['Dashboards','Summary']);
 await expect(review.locator('.nav-branch').nth(1).locator('button')).toHaveText(['Domain Summary','Institute Summary']);
 await expect(page.locator('#appNav .nav-module').nth(1).locator('.nav-group-label')).toHaveText(['Dashboards','Planning','Manage']);
 await expect(page.locator('#appNav .nav-module').nth(2).locator('.nav-group-label')).toHaveText(['Users','Review setup']);
 // Pages sit indented under their module.
 const head=await page.locator('#appNav .nav-section').first().boundingBox(),item=await page.locator('#adminBtn').boundingBox();expect(item.x).toBeGreaterThan(head.x+10);
 const admin=page.getByRole('button',{name:'Admin',exact:true});await expect(admin).toHaveAttribute('aria-expanded','true');
 await admin.click();await expect(admin).toHaveAttribute('aria-expanded','false');await expect(page.locator('#manageUsersBtn')).toHaveCount(0);
 await page.reload();await expect(page.getByRole('button',{name:'Admin',exact:true})).toHaveAttribute('aria-expanded','false');
 await page.getByRole('button',{name:'Admin',exact:true}).click();await expect(page.locator('#manageUsersBtn')).toBeVisible();
 await page.screenshot({path:'test-results/sidebar-tree.png'});
});

test('page filters are in the sidebar, and the sidebar stays in place while the page scrolls',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'admin@example.com');await page.setViewportSize({width:1280,height:480});
 await page.locator('#manageUsersBtn').click();
 const filters=page.locator('#sidebarFilters');await expect(filters).toBeVisible();
 await expect(filters.getByLabel('Search')).toBeVisible();await expect(filters.getByRole('combobox',{name:'Role'})).toBeVisible();await expect(filters.getByLabel('Show removed users')).toBeVisible();
 await filters.getByRole('combobox',{name:'Role'}).selectOption('Admin');await expect(page.getByRole('table',{name:'Users',exact:true}).locator('tbody tr')).toHaveCount(1);
 // A page without filters shows no Filters panel.
 await page.locator('#devReleaseBtn').click();await expect(filters).toBeHidden();
 await page.locator('#adminBtn').click();await expect(filters.getByRole('combobox',{name:'Domain'})).toBeVisible();
 const before=await page.locator('#appSidebar').boundingBox();
 await page.evaluate(()=>scrollTo(0,Math.min(400,document.documentElement.scrollHeight-innerHeight-120)));await page.waitForTimeout(200);
 expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(150);
 const after=await page.locator('#appSidebar').boundingBox();expect(after.y).toBeLessThanOrEqual(0.5);expect(after.y).toBeGreaterThanOrEqual(-0.5);expect(before.y).toBeGreaterThan(after.y);
 await expect(page.locator('#adminBtn')).toBeInViewport();await expect(filters.getByRole('combobox',{name:'Domain'})).toBeInViewport();
 await page.screenshot({path:'test-results/sidebar-scrolled.png'});
});
