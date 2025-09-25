/*
Alerting & Notification Platform - MVP (single-file demo)

README + runnable Node.js/Express app in one file.

Save as `index.js`.

Setup:
  npm init -y
  npm i express body-parser uuid
  node index.js

Endpoints (examples):
  Admin
    POST   /admin/alerts               - create alert
    PUT    /admin/alerts/:id           - update alert (archive/enable/disable/start/expiry)
    GET    /admin/alerts               - list alerts (query: severity, status, audience)

  User
    GET    /users/:userId/alerts       - fetch active alerts for user (includes read/snooze state)
    POST   /users/:userId/alerts/:id/snooze - snooze alert for today
    POST   /users/:userId/alerts/:id/read   - mark read
    POST   /users/:userId/alerts/:id/unread - mark unread

  Demo / Utilities
    POST   /trigger-reminders          - simulate reminder dispatch (runs dispatcher)
    GET    /analytics                  - aggregated metrics

Design notes (in-code):
- OOP classes: Alert, User, Team, NotificationDelivery, UserAlertPreference
- Strategy pattern: Channel classes (InAppChannel) implement send(user, alert)
- Observer-ish: NotificationDispatcher maps alerts -> subscribed users and dispatches
- State-like behavior: UserAlertPreference tracks read/snoozed and expiration logic
- Reminders: For MVP we provide an API to trigger reminders; in real system you'd use cron/queue

This is an educational single-file MVP to show structure and behavior.
*/

const express = require('express')
const bodyParser = require('body-parser')
const { v4: uuidv4 } = require('uuid')

const app = express()
app.use(bodyParser.json())

/* ------------------------------- Models ------------------------------- */

class Alert {
  constructor({ title, message, severity='Info', deliveryTypes=['in-app'], start=null, expiry=null, reminderEnabled=true }) {
    this.id = uuidv4()
    this.title = title
    this.message = message
    this.severity = severity // 'Info' | 'Warning' | 'Critical'
    this.deliveryTypes = deliveryTypes
    this.start = start ? new Date(start) : new Date()
    this.expiry = expiry ? new Date(expiry) : null
    this.reminderEnabled = reminderEnabled
    this.createdAt = new Date()
    this.archived = false
    this.visibility = { org: false, teams: new Set(), users: new Set() } // default: not org-wide
  }

  isActive(now=new Date()) {
    if (this.archived) return false
    if (this.start && now < this.start) return false
    if (this.expiry && now > this.expiry) return false
    return true
  }
}

class User {
  constructor({id, name, teamId=null}) {
    this.id = id || uuidv4()
    this.name = name
    this.teamId = teamId
  }
}

class Team {
  constructor({id, name}){
    this.id = id || uuidv4()
    this.name = name
  }
}

class NotificationDelivery {
  constructor({alertId, userId, channel, timestamp=new Date(), delivered=true}){
    this.id = uuidv4()
    this.alertId = alertId
    this.userId = userId
    this.channel = channel
    this.timestamp = timestamp
    this.delivered = delivered
  }
}

class UserAlertPreference {
  // tracks per-user per-alert state: read/unread, snoozedUntil (date), history
  constructor({userId, alertId}){
    this.userId = userId
    this.alertId = alertId
    this.read = false
    this.snoozedUntil = null // Date until which reminders are suppressed (end of day)
    this.snoozeHistory = [] // [{on: Date}] for audit
  }

  snoozeForToday() {
    const now = new Date()
    // snooze until end of user's current day (midnight next day)
    const endOfDay = new Date(now)
    endOfDay.setHours(23,59,59,999)
    this.snoozedUntil = endOfDay
    this.snoozeHistory.push({on: now})
  }

  isSnoozed(now=new Date()){
    return this.snoozedUntil && now <= this.snoozedUntil
  }
}

/* ------------------------------- Storage (in-memory MVP) ------------------------------- */

const DB = {
  alerts: new Map(), // id -> Alert
  users: new Map(),  // id -> User
  teams: new Map(),  // id -> Team
  deliveries: [],    // NotificationDelivery[]
  userAlertPrefs: new Map(), // key `${userId}:${alertId}` -> UserAlertPreference
}

function getUserPref(userId, alertId){
  const key = `${userId}:${alertId}`
  if (!DB.userAlertPrefs.has(key)) DB.userAlertPrefs.set(key, new UserAlertPreference({userId, alertId}))
  return DB.userAlertPrefs.get(key)
}

/* ------------------------------- Channels (Strategy Pattern) ------------------------------- */

class InAppChannel {
  constructor(){ this.name = 'in-app' }
  send(user, alert){
    // In-app delivery: create a NotificationDelivery log and return success
    const delivery = new NotificationDelivery({alertId: alert.id, userId: user.id, channel: this.name, timestamp: new Date()})
    DB.deliveries.push(delivery)
    // In a real system we'd push to websockets / notification center; here we console.log
    console.log(`[InApp] Delivered Alert(${alert.id}) -> User(${user.id}) : ${alert.title}`)
    return delivery
  }
}

/* ------------------------------- Notification Dispatcher (Observer-like) ------------------------------- */

class NotificationDispatcher {
  constructor(){
    this.channels = { 'in-app': new InAppChannel() }
  }

  registerChannel(name, instance){ this.channels[name] = instance }

  getTargetUsers(alert){
    // Collect users by alert.visibility
    const users = []
    if (alert.visibility.org){
      // all users
      for (const u of DB.users.values()) users.push(u)
    } else {
      // team-targeted
      for (const u of DB.users.values()){
        if (alert.visibility.teams.has(u.teamId)) users.push(u)
        if (alert.visibility.users.has(u.id)) users.push(u)
      }
    }
    // dedupe
    const unique = new Map()
    for (const u of users) unique.set(u.id, u)
    return Array.from(unique.values())
  }

  dispatch(alert, now=new Date()){
    if (!alert.isActive(now)) return []
    if (!alert.reminderEnabled) return []

    const targetUsers = this.getTargetUsers(alert)
    const dispatched = []
    for (const user of targetUsers){
      const pref = getUserPref(user.id, alert.id)
      // skip if snoozed
      if (pref.isSnoozed(now)) continue
      // deliver on channels the alert supports (MVP only in-app)
      for (const ch of alert.deliveryTypes){
        const channel = this.channels[ch]
        if (!channel) continue
        const delivery = channel.send(user, alert)
        dispatched.push(delivery)
      }
    }
    return dispatched
  }
}

const dispatcher = new NotificationDispatcher()

/* ------------------------------- Seed Data ------------------------------- */

; (function seed(){
  // Teams
  const eng = new Team({id: 'team-eng', name: 'Engineering'})
  const mkt = new Team({id: 'team-mkt', name: 'Marketing'})
  DB.teams.set(eng.id, eng)
  DB.teams.set(mkt.id, mkt)

  // Users
  const u1 = new User({id: 'user-1', name: 'Alice', teamId: eng.id})
  const u2 = new User({id: 'user-2', name: 'Bob', teamId: eng.id})
  const u3 = new User({id: 'user-3', name: 'Carol', teamId: mkt.id})
  DB.users.set(u1.id, u1)
  DB.users.set(u2.id, u2)
  DB.users.set(u3.id, u3)

  // Alerts
  const a1 = new Alert({ title: 'Database maintenance', message: 'We will perform maintenance', severity: 'Warning' })
  a1.visibility.org = false
  a1.visibility.teams.add(eng.id)
  DB.alerts.set(a1.id, a1)

  const a2 = new Alert({ title: 'Policy change', message: 'New policy live', severity: 'Info', reminderEnabled: true })
  a2.visibility.org = true
  DB.alerts.set(a2.id, a2)

  const a3 = new Alert({ title: 'Critical outage', message: 'Service is down', severity: 'Critical', reminderEnabled: true })
  // target Bob specifically
  a3.visibility.users.add(u2.id)
  DB.alerts.set(a3.id, a3)

  console.log('Seeded teams, users, alerts')
})()

/* ------------------------------- API Helpers ------------------------------- */

function serializeAlertForUser(alert, userId){
  const pref = getUserPref(userId, alert.id)
  return {
    id: alert.id,
    title: alert.title,
    message: alert.message,
    severity: alert.severity,
    start: alert.start,
    expiry: alert.expiry,
    reminderEnabled: alert.reminderEnabled,
    active: alert.isActive(new Date()),
    read: pref.read,
    snoozed: pref.isSnoozed(new Date()),
    archived: alert.archived
  }
}

/* ------------------------------- Admin Routes ------------------------------- */

// Create Alert
app.post('/admin/alerts', (req, res) => {
  const { title, message, severity, deliveryTypes, start, expiry, reminderEnabled, visibility } = req.body
  if (!title || !message) return res.status(400).json({error: 'title and message required'})
  const alert = new Alert({ title, message, severity, deliveryTypes, start, expiry, reminderEnabled })
  // visibility: { org: bool, teams: [...ids], users: [...ids] }
  if (visibility){
    alert.visibility.org = !!visibility.org
    if (visibility.teams) visibility.teams.forEach(t => alert.visibility.teams.add(t))
    if (visibility.users) visibility.users.forEach(u => alert.visibility.users.add(u))
  }
  DB.alerts.set(alert.id, alert)
  return res.json({alert})
})

// Update/Archive
app.put('/admin/alerts/:id', (req, res) => {
  const a = DB.alerts.get(req.params.id)
  if (!a) return res.status(404).json({error: 'not found'})
  const { title, message, severity, start, expiry, reminderEnabled, archived, visibility } = req.body
  if (title) a.title = title
  if (message) a.message = message
  if (severity) a.severity = severity
  if (start) a.start = new Date(start)
  if (expiry) a.expiry = new Date(expiry)
  if (typeof reminderEnabled === 'boolean') a.reminderEnabled = reminderEnabled
  if (typeof archived === 'boolean') a.archived = archived
  if (visibility){
    a.visibility.org = !!visibility.org
    a.visibility.teams = new Set(visibility.teams || [])
    a.visibility.users = new Set(visibility.users || [])
  }
  DB.alerts.set(a.id, a)
  return res.json({alert: a})
})

// List Alerts with filters
app.get('/admin/alerts', (req, res) => {
  const { severity, status, audience } = req.query
  const now = new Date()
  const list = []
  for (const a of DB.alerts.values()){
    // filter severity
    if (severity && a.severity !== severity) continue
    // status: active|expired|archived
    if (status === 'active' && !a.isActive(now)) continue
    if (status === 'expired' && a.expiry && a.expiry < now) continue
    if (status === 'archived' && !a.archived) continue
    // audience: org|teams|users
    if (audience){
      if (audience === 'org' && !a.visibility.org) continue
      if (audience === 'teams' && a.visibility.teams.size === 0) continue
      if (audience === 'users' && a.visibility.users.size === 0) continue
    }
    list.push({ id: a.id, title: a.title, severity: a.severity, active: a.isActive(now), visibility: { org: a.visibility.org, teams: Array.from(a.visibility.teams), users: Array.from(a.visibility.users) } })
  }
  return res.json({alerts: list})
})

/* ------------------------------- User Routes ------------------------------- */

// Fetch active alerts for a user
app.get('/users/:userId/alerts', (req, res) => {
  const user = DB.users.get(req.params.userId)
  if (!user) return res.status(404).json({error: 'user not found'})
  const now = new Date()
  const results = []
  for (const a of DB.alerts.values()){
    if (!a.isActive(now)) continue
    // determine if alert targets this user
    let targets = false
    if (a.visibility.org) targets = true
    if (a.visibility.users.has(user.id)) targets = true
    if (a.visibility.teams.has(user.teamId)) targets = true
    if (!targets) continue
    results.push(serializeAlertForUser(a, user.id))
  }
  return res.json({alerts: results})
})

// Snooze an alert for current day
app.post('/users/:userId/alerts/:alertId/snooze', (req, res) => {
  const user = DB.users.get(req.params.userId)
  const alert = DB.alerts.get(req.params.alertId)
  if (!user || !alert) return res.status(404).json({error: 'not found'})
  const pref = getUserPref(user.id, alert.id)
  pref.snoozeForToday()
  return res.json({message: 'snoozed for today', snoozedUntil: pref.snoozedUntil})
})

// Mark read
app.post('/users/:userId/alerts/:alertId/read', (req, res) => {
  const user = DB.users.get(req.params.userId)
  const alert = DB.alerts.get(req.params.alertId)
  if (!user || !alert) return res.status(404).json({error: 'not found'})
  const pref = getUserPref(user.id, alert.id)
  pref.read = true
  return res.json({message: 'marked read'})
})

// Mark unread
app.post('/users/:userId/alerts/:alertId/unread', (req, res) => {
  const user = DB.users.get(req.params.userId)
  const alert = DB.alerts.get(req.params.alertId)
  if (!user || !alert) return res.status(404).json({error: 'not found'})
  const pref = getUserPref(user.id, alert.id)
  pref.read = false
  return res.json({message: 'marked unread'})
})

/* ------------------------------- Reminder Trigger (Demo) ------------------------------- */

// Trigger reminders for all active alerts (simulate cron every 2 hours)
app.post('/trigger-reminders', (req, res) => {
  const now = new Date()
  const dispatchedAll = []
  for (const a of DB.alerts.values()){
    if (!a.isActive(now)) continue
    if (!a.reminderEnabled) continue
    const dispatched = dispatcher.dispatch(a, now)
    dispatchedAll.push(...dispatched)
  }
  return res.json({dispatchedCount: dispatchedAll.length, timestamp: now})
})

/* ------------------------------- Analytics ------------------------------- */

app.get('/analytics', (req, res) => {
  const totalAlerts = DB.alerts.size
  const now = new Date()
  const delivered = DB.deliveries.length
  const readCount = Array.from(DB.userAlertPrefs.values()).filter(p => p.read).length
  const snoozedCounts = {}
  for (const a of DB.alerts.values()){
    snoozedCounts[a.id] = 0
  }
  for (const p of DB.userAlertPrefs.values()){
    if (p.isSnoozed(now)) snoozedCounts[p.alertId] = (snoozedCounts[p.alertId]||0)+1
  }
  const severityBreakdown = { Info:0, Warning:0, Critical:0 }
  for (const a of DB.alerts.values()) severityBreakdown[a.severity] = (severityBreakdown[a.severity]||0) + 1
  return res.json({ totalAlerts, delivered, readCount, snoozedCounts, severityBreakdown })
})

/* ------------------------------- Start Server ------------------------------- */

const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log(`Alerting MVP running on http://localhost:${PORT}`))

/* ------------------------------- Notes & Next Steps ------------------------------- */

/*
- Extend channels: implement EmailChannel and SMSChannel and register with dispatcher.registerChannel('email', new EmailChannel())
- Replace in-memory DB with persistent storage (Postgres/Mongo).
- Implement a real scheduler (cron/worker) to call dispatcher.dispatch every 2 hours.
- Add authentication & RBAC for admin endpoints.
- Add pagination and more analytics.
- Add tests for behavior: snooze lifecycle, expiry, delivery logs.
*/
