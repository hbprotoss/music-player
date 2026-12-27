import { hashPassword, validatePassword } from '../server/auth/password'

const password = process.argv[2]
const usage = '用法: npm run hash-password -- <密码>（长度 8–128）'

if (password === undefined) {
  console.error(usage)
  process.exit(1)
}

const error = validatePassword(password)
if (error) {
  console.error(error)
  console.error(usage)
  process.exit(1)
}

console.log(await hashPassword(password))
