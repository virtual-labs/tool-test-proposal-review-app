import {test,expect} from '@playwright/test';
async function login(page,email='admin@example.com'){await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}

test('Admin adds, edits, removes and restores a user; the new user can sign in',async({page,request})=>{
 await request.post('/__test/reset');await login(page);
 await expect(page.locator('#appNav .nav-section')).toHaveText(['Proposal Review','Development Tracking','Admin']);
 await page.locator('#manageUsersBtn').click();
 const table=page.getByRole('table',{name:'Users',exact:true});await expect(table).toContainText('ldc@example.com');
 await expect(table).not.toContainText('disabled@example.com');await page.getByLabel('Show removed users').check();await expect(table).toContainText('disabled@example.com');
 await page.locator('#addUserBtn').click();const dialog=page.locator('#userDialog');
 await page.locator('#userName').fill('New Reviewer');await page.locator('#userEmail').fill('new@example.com');await page.locator('#userRole').selectOption('LDC');
 await page.locator('#userInstitute').selectOption('IIT');await page.locator('#userDomain').selectOption('CSE');
 await page.screenshot({path:'test-results/admin-add-user.png'});
 await page.locator('#saveUserBtn').click();await expect(dialog).toHaveCount(0);await expect(page.locator('#notice')).toContainText('New Reviewer was added');
 const row=table.locator('tr',{hasText:'new@example.com'});await expect(row).toContainText('LDC');
 // Duplicate email is refused with a clear message.
 await page.locator('#addUserBtn').click();await page.locator('#userName').fill('Someone');await page.locator('#userEmail').fill('new@example.com');await page.locator('#userRole').selectOption('Admin');await page.locator('#saveUserBtn').click();
 await expect(page.locator('#error')).toContainText('already has this email');await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
 // Edit to PIC + LDC.
 await row.getByRole('button',{name:'Edit'}).click();await page.locator('#userRole').selectOption('PIC');await page.locator('#userSecondRole').selectOption('LDC');await page.locator('#saveUserBtn').click();
 await expect(row).toContainText('PIC + LDC');
 await row.getByRole('button',{name:'Remove'}).click();await expect(page.locator('#removeUserDialog')).toBeVisible();await page.locator('#confirmRemoveBtn').click();
 await expect(page.locator('#notice')).toContainText('was removed');await expect(row).toContainText('Removed');
 await row.getByRole('button',{name:'Restore'}).click();await expect(row).toContainText('Active');
 await page.screenshot({path:'test-results/admin-manage-users.png',fullPage:true});
 // The Admin's own row offers no Remove.
 await expect(table.locator('tr',{hasText:'admin@example.com'}).getByRole('button',{name:'Remove'})).toHaveCount(0);
 await page.locator('#logoutBtn').click();await login(page,'new@example.com');await expect(page.locator('#roleSelector')).toBeVisible();
});

test('Admin changes assignments and the LDC sees the proposal',async({page,request})=>{
 await request.post('/__test/reset');await login(page);await page.locator('#assignmentsBtn').click();
 const ldc=page.getByRole('combobox',{name:'LDC for A_P2',exact:true});await expect(ldc).toBeVisible();
 await expect(page.locator('#saveAssignmentsBtn')).toBeDisabled();
 await ldc.selectOption({label:'Reviewer'});await expect(page.locator('#saveAssignmentsBtn')).toHaveText('Save 1 change');
 await page.getByRole('combobox',{name:'Second LDC for A_P2',exact:true}).selectOption({label:'Other'});
 // Leaving with unsaved changes asks first.
 page.once('dialog',d=>d.dismiss());await page.locator('#manageUsersBtn').click();await expect(page.locator('#assignmentsPage')).toBeVisible();
 await page.screenshot({path:'test-results/admin-assignments.png',fullPage:true});
 await page.locator('#saveAssignmentsBtn').click();await expect(page.locator('#notice')).toContainText('Assignments saved for 1 proposal');
 await expect(page.getByRole('combobox',{name:'Second LDC for A_P2',exact:true})).toHaveValue(/.+/);
 await page.locator('#logoutBtn').click();await login(page,'ldc@example.com');await expect(page.locator('main')).toContainText('A_P2');
});

test('Admin adds, reorders and withdraws experiments',async({page,request})=>{
 await request.post('/__test/reset');await login(page);await page.locator('#experimentsBtn').click();
 await page.getByRole('table',{name:'Proposals',exact:true}).locator('tr',{hasText:'A_P1'}).getByRole('button',{name:'Edit experiments'}).click();
 for(const title of ['Ohm law','Kirchhoff laws']){await page.locator('#addExperimentBtn').click();await page.getByRole('textbox',{name:/title$/}).last().fill(title);}
 await page.locator('#saveExperimentsBtn').click();await expect(page.locator('#notice')).toContainText('Experiments saved for A_P1');
 await expect(page.locator('#experimentList li')).toHaveCount(2);await expect(page.locator('#experimentList li').first()).toContainText('EXP-');
 await page.getByRole('button',{name:'Move experiment 2 up'}).click();await page.locator('#experimentList li').nth(1).getByRole('button',{name:'Withdraw'}).click();
 await page.locator('#saveExperimentsBtn').click();await expect(page.locator('#notice')).toContainText('Experiments saved');
 await expect(page.getByRole('textbox',{name:'Experiment 1 title'})).toHaveValue('Kirchhoff laws');await expect(page.locator('#experimentList li').nth(1)).toHaveClass(/withdrawn/);
 await page.screenshot({path:'test-results/admin-experiments.png',fullPage:true});
 await page.locator('#backToProposalsBtn').click();await expect(page.getByRole('table',{name:'Proposals',exact:true}).locator('tr',{hasText:'A_P1'})).toContainText('1 (+1 withdrawn)');
});

test('other roles see no Admin pages',async({page,request})=>{
 await request.post('/__test/reset');await login(page,'ldc@example.com');
 for(const id of ['manageUsersBtn','assignmentsBtn','experimentsBtn'])await expect(page.locator('#'+id)).toHaveCount(0);
 const response=await page.request.post('/api',{data:{action:'getManagedUsers',args:['cookie']}});expect(response.status()).toBe(403);
});
