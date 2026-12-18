const fs = require('fs')
const path = require('path')

const dataDir = path.join(__dirname, 'data')
const dbFile = path.join(dataDir, 'realnest.sqlite')

let adapter = null
let writeQueue = Promise.resolve()

function getDatabaseUrl() {
  return String(process.env.DATABASE_URL || '').trim()
}

function getDbEngine() {
  return getDatabaseUrl() ? 'postgres' : 'sqlite'
}

function resolvePgSsl(connectionString) {
  if (process.env.DATABASE_SSL === 'false') return false
  if (/sslmode=disable/i.test(connectionString)) return false
  if (/localhost|127\.0\.0\.1/i.test(connectionString)) return false
  return { rejectUnauthorized: false }
}

function toPgSql(sql) {
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}

function createSqliteAdapter() {
  const sqlite3 = require('sqlite3').verbose()
  fs.mkdirSync(dataDir, { recursive: true })
  const db = new sqlite3.Database(dbFile)

  const run = (sql, params = []) =>
    new Promise((resolve, reject) =>
      db.run(sql, params, function onRun(error) {
        error ? reject(error) : resolve(this)
      })
    )

  const all = (sql, params = []) =>
    new Promise((resolve, reject) =>
      db.all(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)))
    )

  const exec = sql =>
    new Promise((resolve, reject) =>
      db.exec(sql, error => (error ? reject(error) : resolve()))
    )

  return {
    engine: 'sqlite',
    location: dbFile,
    all,
    run,
    async withTransaction(fn) {
      await exec('BEGIN')
      try {
        const result = await fn({ run, all })
        await exec('COMMIT')
        return result
      } catch (error) {
        await exec('ROLLBACK')
        throw error
      }
    },
    async initSchema() {
      await exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          phone TEXT DEFAULT '',
          role TEXT NOT NULL DEFAULT 'customer',
          password TEXT,
          google_id TEXT UNIQUE,
          avatar_url TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS properties (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          type TEXT NOT NULL,
          status TEXT NOT NULL,
          location TEXT NOT NULL,
          city TEXT NOT NULL,
          price REAL NOT NULL,
          bedrooms INTEGER DEFAULT 0,
          bathrooms INTEGER DEFAULT 0,
          area REAL DEFAULT 0,
          description TEXT NOT NULL,
          image_url TEXT DEFAULT '',
          amenities TEXT DEFAULT '[]',
          agent TEXT DEFAULT 'RealNest Agent',
          "agentPhone" TEXT DEFAULT '',
          "agentEmail" TEXT DEFAULT '',
          owner_id INTEGER,
          rating REAL DEFAULT 0,
          reviews INTEGER DEFAULT 0,
          approval_status TEXT NOT NULL DEFAULT 'approved',
          rejection_reason TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS inquiries (
          id INTEGER PRIMARY KEY,
          "propertyId" INTEGER NOT NULL,
          owner_id INTEGER,
          sender_id INTEGER,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT DEFAULT '',
          message TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'unread',
          created_at TEXT NOT NULL
        );
      `)

      const inquiryColumns = await all('PRAGMA table_info(inquiries)')
      if (!inquiryColumns.some(column => column.name === 'owner_id')) {
        await run('ALTER TABLE inquiries ADD COLUMN owner_id INTEGER')
      }
      if (!inquiryColumns.some(column => column.name === 'sender_id')) {
        await run('ALTER TABLE inquiries ADD COLUMN sender_id INTEGER')
      }
      if (!inquiryColumns.some(column => column.name === 'status')) {
        await run("ALTER TABLE inquiries ADD COLUMN status TEXT NOT NULL DEFAULT 'unread'")
      }

      const propertyColumns = await all('PRAGMA table_info(properties)')
      if (!propertyColumns.some(column => column.name === 'approval_status')) {
        await run("ALTER TABLE properties ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'")
      }
      if (!propertyColumns.some(column => column.name === 'rejection_reason')) {
        await run("ALTER TABLE properties ADD COLUMN rejection_reason TEXT DEFAULT ''")
      }
    }
  }
}

function createPostgresAdapter(connectionString) {
  const { Pool } = require('pg')
  const pool = new Pool({
    connectionString,
    ssl: resolvePgSsl(connectionString)
  })

  const run = (sql, params = []) => pool.query(toPgSql(sql), params)
  const all = async (sql, params = []) => {
    const result = await pool.query(toPgSql(sql), params)
    return result.rows
  }

  return {
    engine: 'postgres',
    location: 'Supabase PostgreSQL',
    all,
    run,
    async withTransaction(fn) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const tx = {
          run: (sql, params = []) => client.query(toPgSql(sql), params),
          all: async (sql, params = []) => {
            const result = await client.query(toPgSql(sql), params)
            return result.rows
          }
        }
        const result = await fn(tx)
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },
    async initSchema() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id BIGINT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          phone TEXT DEFAULT '',
          role TEXT NOT NULL DEFAULT 'customer',
          password TEXT,
          google_id TEXT UNIQUE,
          avatar_url TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS properties (
          id BIGINT PRIMARY KEY,
          title TEXT NOT NULL,
          type TEXT NOT NULL,
          status TEXT NOT NULL,
          location TEXT NOT NULL,
          city TEXT NOT NULL,
          price DOUBLE PRECISION NOT NULL,
          bedrooms INTEGER DEFAULT 0,
          bathrooms INTEGER DEFAULT 0,
          area DOUBLE PRECISION DEFAULT 0,
          description TEXT NOT NULL,
          image_url TEXT DEFAULT '',
          amenities TEXT DEFAULT '[]',
          agent TEXT DEFAULT 'RealNest Agent',
          "agentPhone" TEXT DEFAULT '',
          "agentEmail" TEXT DEFAULT '',
          owner_id BIGINT,
          rating DOUBLE PRECISION DEFAULT 0,
          reviews INTEGER DEFAULT 0,
          approval_status TEXT NOT NULL DEFAULT 'approved',
          rejection_reason TEXT DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS inquiries (
          id BIGINT PRIMARY KEY,
          "propertyId" BIGINT NOT NULL,
          owner_id BIGINT,
          sender_id BIGINT,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT DEFAULT '',
          message TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'unread',
          created_at TEXT NOT NULL
        );
        ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS owner_id BIGINT;
        ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS sender_id BIGINT;
        ALTER TABLE inquiries ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'unread';
        ALTER TABLE properties ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved';
        ALTER TABLE properties ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT '';
      `)
    }
  }
}

function normalizeUser(user) {
  return {
    ...user,
    id: Number(user.id),
    phone: user.phone || '',
    role: user.role || 'customer',
    avatar_url: user.avatar_url || ''
  }
}

function normalizeProperty(property) {
  return {
    ...property,
    id: Number(property.id),
    price: Number(property.price),
    bedrooms: Number(property.bedrooms || 0),
    bathrooms: Number(property.bathrooms || 0),
    area: Number(property.area || 0),
    owner_id: property.owner_id != null ? Number(property.owner_id) : null,
    rating: Number(property.rating || 0),
    reviews: Number(property.reviews || 0),
    amenities: Array.isArray(property.amenities)
      ? property.amenities
      : JSON.parse(property.amenities || '[]'),
    approval_status: property.approval_status || 'approved',
    rejection_reason: property.rejection_reason || ''
  }
}

function normalizeInquiry(inquiry) {
  return {
    ...inquiry,
    id: Number(inquiry.id),
    propertyId: Number(inquiry.propertyId),
    owner_id: inquiry.owner_id != null ? Number(inquiry.owner_id) : null,
    sender_id: inquiry.sender_id != null ? Number(inquiry.sender_id) : null,
    phone: inquiry.phone || '',
    message: inquiry.message || '',
    status: inquiry.status || 'unread'
  }
}

async function initDatabase(seed) {
  const connectionString = getDatabaseUrl()
  adapter = connectionString ? createPostgresAdapter(connectionString) : createSqliteAdapter()
  await adapter.initSchema()

  const rows = await adapter.all('SELECT COUNT(*) AS count FROM properties')
  const count = Number(rows[0]?.count || 0)
  if (count === 0) {
    let legacy = null
    const legacyFile = path.join(dataDir, 'store.json')
    if (fs.existsSync(legacyFile)) {
      try {
        legacy = JSON.parse(fs.readFileSync(legacyFile, 'utf8'))
      } catch {
        legacy = null
      }
    }
    const source = legacy?.properties?.length ? legacy : seed
    await importStore(source)
  }

  await ensureAdminUser()
  return adapter.location
}

async function ensureAdminUser() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) return

  const bcrypt = require('bcryptjs')
  const existing = (await adapter.all('SELECT id FROM users WHERE email = ?', [email]))[0]
  const hash = await bcrypt.hash(password, 12)
  const adminName = process.env.ADMIN_NAME?.trim() || 'RealNest Admin'

  if (existing) {
    await adapter.run("UPDATE users SET role = 'admin', password = ?, name = ? WHERE id = ?", [
      hash,
      adminName,
      existing.id
    ])
  } else {
    await adapter.run(
      'INSERT INTO users (id, name, email, phone, role, password, google_id, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [Date.now(), adminName, email, '', 'admin', hash, null, '', new Date().toISOString()]
    )
  }
}

async function importStore(source, replace = false) {
  await adapter.withTransaction(async tx => {
    if (replace) {
      await tx.run('DELETE FROM inquiries')
      await tx.run('DELETE FROM properties')
      await tx.run('DELETE FROM users')
    }

    for (const user of source.users || []) {
      await tx.run(
        `INSERT INTO users (id, name, email, phone, role, password, google_id, avatar_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [
          user.id,
          user.name,
          user.email,
          user.phone || '',
          user.role || 'customer',
          user.password || null,
          user.google_id || null,
          user.avatar_url || '',
          user.created_at || new Date().toISOString()
        ]
      )
    }

    for (const p of source.properties || []) {
      await tx.run(
        `INSERT INTO properties (
           id, title, type, status, location, city, price, bedrooms, bathrooms, area,
           description, image_url, amenities, agent, "agentPhone", "agentEmail", owner_id,
           rating, reviews, approval_status, rejection_reason, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [
          p.id,
          p.title,
          p.type,
          p.status,
          p.location,
          p.city || p.location,
          p.price,
          p.bedrooms || 0,
          p.bathrooms || 0,
          p.area || 0,
          p.description,
          p.image_url || p.image || '',
          JSON.stringify(p.amenities || []),
          p.agent || 'RealNest Agent',
          p.agentPhone || '',
          p.agentEmail || '',
          p.owner_id || null,
          p.rating || 0,
          p.reviews || 0,
          p.approval_status || 'approved',
          p.rejection_reason || '',
          p.created_at || new Date().toISOString()
        ]
      )
    }

    for (const item of source.inquiries || []) {
      await tx.run(
        `INSERT INTO inquiries
         (id, "propertyId", owner_id, sender_id, name, email, phone, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [
          item.id,
          item.propertyId,
          item.owner_id || null,
          item.sender_id || null,
          item.name,
          item.email,
          item.phone || '',
          item.message || '',
          item.status || 'unread',
          item.created_at || new Date().toISOString()
        ]
      )
    }
  })
}

async function loadStore() {
  const [users, properties, inquiries] = await Promise.all([
    adapter.all('SELECT * FROM users ORDER BY created_at DESC'),
    adapter.all('SELECT * FROM properties ORDER BY created_at DESC'),
    adapter.all('SELECT * FROM inquiries ORDER BY created_at DESC')
  ])

  return {
    users: users.map(normalizeUser),
    properties: properties.map(normalizeProperty),
    inquiries: inquiries.map(normalizeInquiry)
  }
}

function saveStore(nextStore) {
  const task = writeQueue.then(() => importStore(nextStore, true))
  writeQueue = task.catch(() => {})
  return task
}

module.exports = { initDatabase, loadStore, saveStore, dbFile, getDbEngine }
