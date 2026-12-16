import { readFileSync } from 'node:fs'
import { chooseFile } from '../../web/context.mjs'
const { input, settings } = JSON.parse(readFileSync(0, 'utf8'))
console.log(JSON.stringify(chooseFile(input, settings)))
