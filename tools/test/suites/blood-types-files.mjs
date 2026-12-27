import { web } from '../suite.mjs'
// The probe builds a temporary game, so run it outside the workspace checks.
export default { run: ['node', 'engine/blood_types/test/files.mjs'], of: ['engine/blood_types', 'engine/plat', 'engine/rhi/web/blood_types.js', 'engine/rhi/web/host.js'], reads: web, card: true, alone: true, guess: 45 }
