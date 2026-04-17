import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import * as schema from '@/db/schema'

// prepare: false is REQUIRED for Supabase transaction pooler.
// Prepared statements break through pgbouncer. Spec §2 intro + Q9.
const client = postgres(process.env.DATABASE_URL!, { prepare: false })

export const db = drizzle(client, { schema })
