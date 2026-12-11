import {test,expect} from '@playwright/test';
async function login(page,email){await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}

test('a PIC plans chosen experiments of a selected lab and submits them for approval',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'ldc@example.com');
 // As LDC there is no Development Tracking; as PIC there is.
 await expect(page.locator('#devPlanningBtn')).toHaveCount(0);
 await page.locator('#roleSelector').selectOption('PIC');await expect(page.locator('#devPlanningBtn')).toBeVisible();
 await expect(page.locator('#appNav .nav-section').nth(1)).toHaveText('Development Tracking');
 await page.locator('#devPlanningBtn').click();
 const labs=page.getByRole('table',{name:'Labs',exact:true});await expect(labs).toContainText('A_P1');await expect(labs).not.toContainText('A_P2');
 await expect(labs.locator('tr',{hasText:'A_P1'})).toContainText('Not planned');
 await page.screenshot({path:'test-results/dev-lab-list.png',fullPage:true});
 await labs.locator('tr',{hasText:'A_P1'}).getByRole('button',{name:'Plan'}).click();
 await expect(page.locator('#submitPlanBtn')).toBeDisabled();
 const table=page.getByRole('table',{name:'Experiments',exact:true});
 await table.getByRole('checkbox',{name:'Include EXP-0001'}).check();await table.getByRole('checkbox',{name:'Include EXP-0002'}).check();
 await table.getByRole('combobox',{name:'Financial year for EXP-0002'}).selectOption('2027-28');
 await table.getByLabel('Planned start for EXP-0001').fill('2026-12-15');
 await page.locator('#saveDraftBtn').click();await expect(page.locator('#notice')).toContainText('Draft plan saved for A_P1');
 await expect(table.getByRole('checkbox',{name:'Include EXP-0002'})).toBeChecked();await expect(table.getByRole('combobox',{name:'Financial year for EXP-0002'})).toHaveValue('2027-28');
 // Whole lab picks every experiment; the summary counts them per year.
 await page.getByLabel('Whole lab').check();await expect(table.getByRole('checkbox',{name:'Include EXP-0003'})).toBeChecked();
 await page.screenshot({path:'test-results/dev-lab-plan.png',fullPage:true});
 await page.locator('#submitPlanBtn').click();await expect(page.locator('#submitPlanDialog')).toContainText('2 in 2026-27, 1 in 2027-28');
 await page.locator('#confirmSubmitPlanBtn').click();await expect(page.locator('#notice')).toContainText('sent for Admin approval');
 await expect(page.locator('#waitingApproval')).toBeVisible();await expect(table.getByRole('checkbox',{name:'Include EXP-0001'})).toBeDisabled();
 await page.locator('#backToLabsBtn').click();await expect(labs.locator('tr',{hasText:'A_P1'})).toContainText('Waiting for approval');
});

test('an Admin sees every institute\'s labs; other roles see no Development Tracking',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'admin@example.com');
 await page.locator('#devPlanningBtn').click();
 const labs=page.getByRole('table',{name:'Labs',exact:true});await expect(labs).toContainText('A_P1');await expect(labs).not.toContainText('A_P2');
 await page.getByLabel('Show labs that were not selected').check();await expect(labs.locator('tr',{hasText:'A_P2'})).toContainText('Not selected');
 await labs.locator('tr',{hasText:'A_P2'}).getByRole('button',{name:'View'}).click();await expect(page.locator('#labPlanPage')).toContainText('must allow it into development');
 await page.locator('#logoutBtn').click();await login(page,'other@example.com');await expect(page.locator('#devPlanningBtn')).toHaveCount(0);
});
