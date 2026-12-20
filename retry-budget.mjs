import {readFileSync} from 'node:fs'
const read = name => JSON.parse(readFileSync(name, 'utf8'))
const delays = read('delays.json')
const budget = read('budget.json')
if (!Array.isArray(delays) || !delays.length || ![...delays,budget].every(x => Number.isSafeInteger(x) && x > 0)) throw Error('invalid input')
const total = delays.reduce((a,b) => a+b,0)
console.log(JSON.stringify({total,budget,retries:delays.length,expected:'total < budget',next:total>=budget?'Review the schedule with the owner. Keep the budget fixed.':null}))
process.exitCode = total < budget ? 0 : 1
