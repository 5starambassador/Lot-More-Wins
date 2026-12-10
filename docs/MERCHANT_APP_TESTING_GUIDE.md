# Merchant App Testing Guide

Follow the steps in order, from Test 1 to Test 18. Later tests use the bills and money from earlier ones.

Tick a box only if you see exactly what "You should see" says. If not, note it in the table at the end and go on to the next test.

**Time needed:** about 1 hour.

---

## The three screens you will use

| Name in this guide | What it is | Who uses it in real life |
|---|---|---|
| **Merchant app** (green) | The app being tested | A driver, hotel or shop who sends guests to us |
| **Outlet app** (red) | Outlet Admin app | The cashier at the restaurant |
| **Admin panel** | Super Admin website | The Lot More Wins office |

**How it works in one line:** the merchant shares a QR → the guest shows it at the outlet → the guest gets a discount → the merchant earns a commission → we pay the merchant by UPI.

---

## Before you start

Ask the technical person to confirm these points:

- [ ] The web server has been **restarted** today.
- [ ] All three screens are connected to the **test** system, **not the live one**.
- [ ] You have a login for the Outlet app at **Ten Dens Gyros**, and it is switched on for merchant guests.
- [ ] You have a login for the Admin panel.

Keep these ready:

- An **email address you can open**, which has never been used in the Merchant app.
- **Two 10-digit mobile numbers**: one for the merchant and a different one for the guest. Made-up numbers are fine. They must start with 6, 7, 8 or 9.
- A made-up UPI ID, for example `test@upi`. No real money moves in this test.

> The amounts in this guide are for **Ten Dens Gyros** with a **7.5% guest discount** and a **7.5% commission**, no GST and no service charge. With other settings your amounts will be different.

---

## Part 1: Joining and signing in

### Test 1: Create an account (Merchant app)

1. Open the app and tap **Become a merchant partner**.
2. Tap **Continue** without filling anything in.
3. Now fill in the form. Fields with a red `*` are required.
4. Tap **Continue**.
5. Open your email, copy the 6-digit code and type it in. Check the spam folder too.
6. Choose a password (at least 8 characters) and tap **Create my account**.

**You should see**
- [ ] Step 2: messages telling you which fields are missing.
- [ ] Step 5: the code arrives within 2 minutes.
- [ ] Step 6: the Home page opens and says your account is **waiting for approval**.
- [ ] The **Show QR** and **Share** buttons are faded and cannot be used yet.

### Test 2: Approve the merchant (Admin panel)

1. Open **Merchant partners** in the left menu.
2. Find your new merchant and open it.
3. Click **Approve** and confirm.
4. Go back to the Merchant app and pull the Home page down to refresh.

**You should see**
- [ ] The "waiting for approval" message is gone.
- [ ] **Show QR** and **Share** now work.
- [ ] An email arrives saying the account is approved.

### Test 3: Sign out and sign in (Merchant app)

1. Go to **Profile** → **Sign out** and confirm.
2. Tap **I already have an account**.
3. Enter your email with a **wrong** password.
4. Enter your email with the **correct** password.

**You should see**
- [ ] Wrong password: "Incorrect email or password". You stay on the sign-in page.
- [ ] Correct password: the Home page opens.

### Test 4: Forgot password (Merchant app)

1. Sign out again.
2. On the sign-in page, tap **Forgot password?**
3. Enter your email and tap **Email me a code**.
4. Type the code and a **new** password, then tap **Save password and sign in**.

**You should see**
- [ ] The code arrives by email.
- [ ] You are signed in with the new password.

---

## Part 2: Sharing and earning

### Test 5: QR and sharing (Merchant app)

1. On Home, tap **Show QR**.
2. Go back and tap **Share**. Send it to yourself on WhatsApp.

**You should see**
- [ ] A large QR with your business name and your merchant code below it. **Write the code down.**
- [ ] The shared message contains a link and your merchant code.

> Until the new website is live, the shared link may not open. That is expected for now and is not a failure.

### Test 6: First guest bill (Outlet app)

1. Open the **Scan** tab.
2. Scan the merchant's QR. If you can't scan it, tap **Enter code**, type the merchant code and tap **Verify code**.
3. Enter the guest's mobile number and name.
4. Enter the bill amount **2000**.
5. Check the amounts, then tap **Confirm**.

**You should see**

| Line | Amount |
|---|---|
| Bill amount | ₹2,000 |
| Merchant discount (7.5%) | − ₹150 |
| **Guest pays** | **₹1,850** |

- [ ] The amounts match the table.
- [ ] After you confirm, a "Done" page shows a bill number.

### Test 7: The merchant earns (Merchant app)

1. Open **Home** and pull down to refresh.
2. Open **Referrals** and look at **Guests**, then **Bills**.
3. Open **Wallet**.

**You should see**
- [ ] The wallet balance is **₹150**.
- [ ] The guest is listed with some digits of the mobile number hidden.
- [ ] The bill shows **+₹150**, 7.5% of ₹2,000.

### Test 8: Second bill (Outlet app)

1. Scan the merchant's QR again.
2. Use the **same guest mobile number** and the amount **1000**. Confirm.

**You should see**
- [ ] The guest pays **₹925**.
- [ ] The Merchant app wallet is now **₹225** (150 + 75) after a refresh.

### Test 9: Things that must be refused (Outlet app)

1. Make a bill of **500** for the guest. **Within 1 minute**, try exactly the same bill again.
2. Try a bill where the guest's mobile number is the **merchant's own** number.

**You should see**
- [ ] Step 1: the second bill is refused, so nobody is billed twice.
- [ ] Step 2: refused. A merchant cannot earn from their own bill.

> The first ₹500 bill is real and earns ₹37.50, so the wallet is now **₹262.50**.

### Test 10: One meal, one programme (Outlet app)

For this test you also need a Lot More Wins partner's **referral QR** (from the Partner app).

1. Scan the partner's **referral QR**.
2. Enter the **same guest mobile number** and the amount **2000**, the same as Test 6. Do this on the **same day** as Test 6.
3. Change the amount to **800**. **Do not complete this bill.**

**You should see**
- [ ] ₹2000 is **refused**. The message says the person was already billed here today.
- [ ] ₹800 shows a yellow warning, "Already billed here today", but can be completed.

### Test 11: Billing history (Outlet app)

1. Open the **History** tab.
2. Tap **All**, then **LMW**, then **Merchant guests**.
3. Tap one merchant guest bill.

**You should see**
- [ ] It opens on **All**, with every bill in one list.
- [ ] **LMW** shows only Lot More Wins bills.
- [ ] **Merchant guests** shows only guests sent by merchants.
- [ ] Tapping a bill opens its full details.

---

## Part 3: Getting paid

### Test 12: Create a payout (Admin panel)

1. Open **Merchant partners** and open your merchant.
2. Click **Create payout** and create it for the whole balance.
3. In the Merchant app, refresh **Home**, then open **Wallet** → **Payout history**.

**You should see**
- [ ] The payout is **₹262.50**.
- [ ] The wallet balance is **₹0**.
- [ ] The payout shows as **On its way**.

### Test 13: Mark the payout as paid (Admin panel)

In real life, Finance pays by UPI and then uploads this sheet.

1. Open **Merchant payouts** and click **Download sheet**.
2. Open the file in Excel and find your merchant's row on the **Payouts** sheet.
3. Fill in these three columns in that row:

   | Column | Type this |
   |---|---|
   | `status` | PAID |
   | `paid_on` | Today's date, like 2026-12-10 |
   | `upi_txn_ref` | A reference nobody has used before, like TEST0001 |

4. Save the file. Don't change anything else.
5. Back in **Merchant payouts**, click **Choose file** and pick the file.
6. Check the preview, then click **Apply 1 change**.

**You should see**
- [ ] The preview says 1 payout will be marked Paid.
- [ ] In the Merchant app, the payout shows as **Paid** with your reference.
- [ ] An email about the payout arrives.

### Test 14: Cancel a bill (Admin panel)

1. Open **Merchant partners** → **Bills**.
2. Open the **₹1,000** bill from Test 8.
3. Click **Cancel bill**, type a reason such as "Guest returned the food", and confirm.
4. Refresh the Merchant app and open **Wallet**.

**You should see**
- [ ] The wallet shows **−₹75**. This is correct: the commission had already been paid, so it is taken back.
- [ ] A message explains that the next commission clears this first.
- [ ] The bill is marked **Cancelled** in the Merchant app, with your reason in the Wallet.
- [ ] The bill is marked **Cancelled** in the Outlet app's History too.

### Test 15: Earn it back (Outlet app)

1. Make a new merchant bill for **2000** for the guest.
2. Refresh the Merchant app.

**You should see**
- [ ] The wallet shows **₹75** (150 − 75).

---

## Part 4: Account and safety

### Test 16: Change the UPI ID (Merchant app)

1. Go to **Profile** → **UPI ID**.
2. Type a new UPI ID and tap **Save** without a password.
3. Enter a **wrong** password and tap **Save**.
4. Enter the **correct** password and tap **Save**.

**You should see**
- [ ] No password or a wrong password: it is not saved, and a message says why.
- [ ] Correct password: the new UPI ID is saved.
- [ ] Home says payouts are **on hold** until the same time tomorrow.
- [ ] An email says the UPI ID was changed.
- [ ] In the Admin panel, the **Create payout** button for this merchant is faded and cannot be clicked until the hold ends.

### Test 17: Change the password (Merchant app, two phones)

1. Sign in to the same account on a **second phone**.
2. On the first phone, go to **Profile** → **Change password** and change it.
3. On the second phone, refresh any page.

**You should see**
- [ ] The first phone stays signed in.
- [ ] The second phone is signed out.

### Test 18: Delete the account (Merchant app)

Do this last.

1. Go to **Profile** → **Delete account**.
2. Enter your password and tap **Delete my account**.

**You should see**
- [ ] It is **refused**, because the wallet still has ₹75.

To finish this test, wait until the 24-hour hold from Test 16 is over. Then:

3. Repeat Tests 12 and 13 to pay out the last ₹75. Use a **new** reference, like TEST0002.
4. Delete the account again.
5. Try to sign in with the same email and password.

**You should see**
- [ ] The account is deleted and you are signed out.
- [ ] You cannot sign in any more.
- [ ] The Admin panel shows the account as **Deleted**.

---

## Extra checks: suspend and reject (Admin panel)

You need a second test merchant, with a different email and mobile number. Create it as in Test 1.

1. **Reject** it while it is waiting for approval, then wait up to 1 minute with the app open.
2. Create another merchant and approve it. Then click **Suspend** and refresh the app.

**You should see**
- [ ] Both times the app signs the merchant out and the sign-in page shows the reason.

---

## Quick look at every page

Open each page once on a real phone: Home, Referrals, Wallet, Payouts, Profile, My QR, Edit details.

- [ ] All text is easy to read and nothing is cut off.
- [ ] Every button does something when tapped.
- [ ] Back buttons go to the right page.
- [ ] With mobile data and Wi-Fi turned off, the app shows a clear message and does not close by itself.

---

## If something is wrong

Take a screenshot and fill in one row per problem.

| Test no. | What I did | What I saw | Phone model | Date and time |
|---|---|---|---|---|
| Example: 8 | Made a bill of 1000 | Guest pays showed ₹1,000, not ₹925 | Samsung A14 | 10 Dec, 4:30 pm |
| | | | | |
| | | | | |
| | | | | |

## Final result

| | |
|---|---|
| Tested by | |
| Date | |
| Tests passed (out of 18) | |
| Ready to launch? (Yes / No) | |
