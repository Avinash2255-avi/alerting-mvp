📌 Overview

This is a lightweight alerting and notification system built with Node.js & Express.
It allows Admins to create/manage alerts and control visibility (organization, team, user), while Users can receive, snooze, and mark alerts as read/unread.

Alerts re-trigger every 2 hours (simulated via /trigger-reminders) until snoozed or expired.
Analytics are provided for alerts created, delivered, read, and snoozed.

🚀 Setup & Run
1. Clone or create folder
mkdir alerting-mvp
cd alerting-mvp

2. Install dependencies
npm init -y
npm install express body-parser uuid

3. Add the app file

Save the provided code into a file named:

index.js

4. Start the server
node index.js


Expected output:

Seeded teams, users, alerts
Alerting MVP running on http://localhost:3000

👤 Seed Data

Preloaded users and teams:

Teams:

team-eng (Engineering)

team-mkt (Marketing)

Users:

user-1 → Alice (Engineering)

user-2 → Bob (Engineering)

user-3 → Carol (Marketing)

Preloaded alerts:

Database maintenance (Warning, Engineering team only)

Policy change (Info, Org-wide)

Critical outage (Critical, only for user-2)

📡 API Endpoints
🔹 Admin APIs

List alerts

curl http://localhost:3000/admin/alerts


Create alert

curl -X POST http://localhost:3000/admin/alerts \
  -H "Content-Type: application/json" \
  -d '{"title":"New Alert","message":"Test message","severity":"Info","visibility":{"org":true}}'


Update alert

curl -X PUT http://localhost:3000/admin/alerts/<alert-id> \
  -H "Content-Type: application/json" \
  -d '{"archived":true}'

🔹 User APIs

Fetch alerts for a user

curl http://localhost:3000/users/user-1/alerts


Snooze an alert (for today)

curl -X POST http://localhost:3000/users/user-1/alerts/<alert-id>/snooze


Mark alert read/unread

curl -X POST http://localhost:3000/users/user-1/alerts/<alert-id>/read
curl -X POST http://localhost:3000/users/user-1/alerts/<alert-id>/unread

🔹 Reminder Simulation

Trigger reminders (simulates the 2-hour recurring delivery)

curl -X POST http://localhost:3000/trigger-reminders


Check the server logs — you should see delivery lines like:

[InApp] Delivered Alert(<alert-id>) -> User(user-1) : Database maintenance

🔹 Analytics

View metrics

curl http://localhost:3000/analytics


Example response:

{
  "totalAlerts": 3,
  "delivered": 6,
  "readCount": 1,
  "snoozedCounts": {"<alert-id>":1},
  "severityBreakdown": {"Info":1,"Warning":1,"Critical":1}
}

📖 How to Demo

Run the server: node index.js

Open a new terminal and:

List alerts (/admin/alerts)

Fetch alerts for user-1

Trigger reminders (/trigger-reminders)

Snooze one alert for user-1

Trigger reminders again → user-1 should not get that alert

View analytics (/analytics)

Show console logs for deliveries.