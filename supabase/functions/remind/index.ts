// Sends the workout reminders to phones. Only the database calls this, with a password it made itself (see schema.sql).
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

const HOME = 'https://salmaan730.github.io/workout-app/'
const TEXT = {
  hello: { title: 'Reminders are on', body: 'This is how they look on your phone.' },
  workout: { title: 'Workout day', body: 'Your workout is ready. How is your energy today?' },
  again: { title: 'Still time to train', body: 'A light workout counts too. No energy left? Then rest.' },
  rest: { title: 'Rest day', body: 'Nothing to do today. Your muscles grow while you rest.' },
}

Deno.serve(async (req) => {
  const key = req.headers.get('x-remind-key')
  if (!key) return new Response('Not allowed', { status: 401 })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!).default)

  // The first call makes the pair of keys that phones use to know a reminder comes from this app
  const { data: keys, error } = await db.rpc('push_keys', { p_key: key, p_new: webpush.generateVAPIDKeys() })
  if (error || !keys) return new Response('Not allowed', { status: 401 })
  const { data: due, error: failed } = await db.rpc('take_reminders')
  if (failed) return Response.json({ error: failed.message }, { status: 500 })

  const results = await Promise.all((due ?? []).map(async (d: { endpoint: string; p256dh: string; auth: string; kind: keyof typeof TEXT }) => {
    try {
      const { statusCode } = await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
        JSON.stringify(TEXT[d.kind]),
        { vapidDetails: { subject: HOME, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 7200, urgency: 'high', timeout: 8000 })
      return statusCode
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode ?? 0
      if (status === 404 || status === 410) await db.from('push_devices').delete().eq('endpoint', d.endpoint) // this phone turned them off
      else console.error('Reminder not sent:', status, (e as Error).message)
      return status
    }
  }))
  return Response.json({ publicKey: keys.publicKey, results })
})
