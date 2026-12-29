/** Docker remembers every folder it is given and will not start while one is missing. Project folders come and go with branches. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('the scratch restore shares only the backups folder with Docker, read-only', () => {
  const script = readFileSync('scripts/scratch/restore.ps1', 'utf8')
  expect(script.match(/(?:-v|--volume|--mount)[ =]\S+/g)).toEqual(['-v "${root}:/backups:ro"'])
})
