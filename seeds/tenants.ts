import fs from 'node:fs'
import path from 'node:path'

function loadBrandVoice(slug: string): string {
  return fs.readFileSync(
    path.join(process.cwd(), 'seeds/brand-voice', `${slug}.md`),
    'utf8',
  )
}

export const TENANT_SEEDS = [
  {
    name: "Mike's Plumbing",
    business_type: 'plumbing',
    location: 'Austin, TX',
    brand_voice_md: loadBrandVoice('mikes-plumbing'),
  },
  {
    name: "Sarah's Roofing",
    business_type: 'roofing',
    location: 'Denver, CO',
    brand_voice_md: loadBrandVoice('sarahs-roofing'),
  },
] as const
