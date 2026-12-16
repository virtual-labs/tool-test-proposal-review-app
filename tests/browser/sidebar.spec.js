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
 await expect(filters.getByRole('searchbox')).toHaveCount(0);await expect(filters.getByRole('combobox',{name:'Role'})).toBeVisible();await expect(filters.getByLabel('Show removed users')).toBeVisible();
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

test('the banner search narrows the open page and clears on another page; the Filters panel collapses',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'admin@example.com');await page.setViewportSize({width:1440,height:900});
 const search=page.getByRole('searchbox',{name:'Search this page'});await expect(search).toBeVisible();
 await page.locator('#manageUsersBtn').click();const users=page.getByRole('table',{name:'Users',exact:true});await expect(users.locator('tbody tr')).toHaveCount(4);
 await search.fill('other');await expect(users.locator('tbody tr')).toHaveCount(1);await expect(users).toContainText('other@example.com');
 await search.fill('reviewer iit');await expect(users.locator('tbody tr')).toHaveCount(1);await expect(users).toContainText('Reviewer');
 await page.screenshot({path:'test-results/search-banner.png'});
 await search.press('Escape');await expect(search).toHaveValue('');await expect(users.locator('tbody tr')).toHaveCount(4);
 await search.fill('A_P2');await page.locator('#assignmentsBtn').click();await expect(search).toHaveValue('');
 await search.fill('A_P2');await expect(page.getByRole('table',{name:'Assignments',exact:true}).locator('tbody tr')).toHaveCount(1);
 // The Development Dashboard counts what the search leaves.
 await page.locator('#devPlanningBtn').click();await search.fill('nothing like this');await expect(page.locator('#labPlanningPage')).toContainText('No records');
 const toggle=page.getByRole('button',{name:'Filters',exact:true});await page.locator('#manageUsersBtn').click();await expect(toggle).toHaveAttribute('aria-expanded','true');
 await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(page.locator('#sidebarFilters').getByRole('combobox',{name:'Role'})).toBeHidden();
 await page.reload();await expect(page.getByRole('button',{name:'Filters',exact:true})).toHaveAttribute('aria-expanded','false');
 await page.getByRole('button',{name:'Filters',exact:true}).click();await expect(page.locator('#sidebarFilters').getByRole('combobox',{name:'Role'})).toBeVisible();
});

test('the search box has a clear button',async({page,request})=>{
 await request.post('/__test/reset');await login(page,'admin@example.com');
 const search=page.getByRole('searchbox',{name:'Search this page'});await expect(page.getByRole('button',{name:'Clear search'})).toHaveCount(0);
 await search.fill('A_P1');await page.getByRole('button',{name:'Clear search'}).click();await expect(search).toHaveValue('');
 await search.fill('A_P1');await page.screenshot({path:'test-results/search-clear.png',clip:{x:0,y:0,width:1280,height:80}});
});

test('Refresh is a button in the banner, with when the data was last loaded',async({page,request})=>{
 await request.post('/__test/reset');await login(page,'admin@example.com');await page.setViewportSize({width:1440,height:900});
 const refresh=page.getByRole('button',{name:'Refresh data'});
 await expect(page.locator('#appHeader #refreshBtn')).toBeVisible();await expect(page.locator('#appSidebar #refreshBtn')).toHaveCount(0);
 await expect(page.locator('.topnav-updated')).toHaveText('Updated just now');
 await refresh.click();await expect(page.locator('.topnav-updated')).toHaveText('Updated just now');
 await page.screenshot({path:'test-results/banner-refresh.png',clip:{x:0,y:0,width:1440,height:70}});
 await page.setViewportSize({width:390,height:844});await expect(refresh).toBeInViewport();
 await page.screenshot({path:'test-results/banner-refresh-mobile.png',clip:{x:0,y:0,width:390,height:200}});
});
