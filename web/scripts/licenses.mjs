import { readFile, writeFile } from 'node:fs/promises'

const packages = ['react', 'react-dom', 'scheduler', 'lucide-react']
const notices = await Promise.all(packages.map(async name =>
  name + '\n\n' + await readFile(new URL('../node_modules/' + name + '/LICENSE', import.meta.url), 'utf8')
))
await writeFile(new URL('../../xiaomusic/static/music-ui/THIRD_PARTY_NOTICES.txt', import.meta.url), notices.join('\n\n'))
