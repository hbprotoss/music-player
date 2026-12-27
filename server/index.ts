import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { createApp } from './app'
import { loadConfig } from './config'
import { openDatabase } from './db'

if (existsSync('.env')) {
  process.loadEnvFile('.env')
}

const config = loadConfig()
const db = openDatabase(config.dbPath)
const app = await createApp({ config, db })

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`SHIYIN API listening on http://localhost:${info.port}`)
})
