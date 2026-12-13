// In synthetic UI tests only, isolate test data from the user's login keychain.
// No disk access to an existing profile. Test data is lost on process exit.
export async function isolatedStore(app){
  await app.evaluate(({safeStorage,app})=>{
    if(!app.commandLine.hasSwitch('user-data-dir')||!app.getPath('userData').includes('/echo-'))throw Error('Test profile required')
    const records=new Map()
    safeStorage.isEncryptionAvailable=()=>true
    safeStorage.encryptString=value=>{
      const id=String(records.size+1)
      records.set(id,value)
      return Buffer.from(id)
    }
    safeStorage.decryptString=bytes=>records.get(bytes.toString())
  })
}
