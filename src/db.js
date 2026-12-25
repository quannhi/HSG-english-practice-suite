const DB_NAME = 'hsg-english-arena';
const DB_VERSION = 4;
const stores = ['exams', 'attempts', 'drafts', 'recordings', 'sessions', 'settings', 'review', 'documents', 'annotations', 'mistakes', 'mistakeEvents', 'wallets', 'coinTransactions', 'shopItems', 'inventory', 'milestones'];

let connection;
function createStore(db, upgradeTransaction, name, keyPath, indexes = []) {
  if (db.objectStoreNames.contains(name)) return upgradeTransaction.objectStore(name);
  const store = db.createObjectStore(name, { keyPath });
  for (const [indexName, path, options] of indexes) {
    if (!store.indexNames.contains(indexName)) store.createIndex(indexName, path, options);
  }
  return store;
}

export function openDb() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = event => {
      upgradeDatabase(request.result, request.transaction, event.oldVersion);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
    request.onerror = () => { connection = null; reject(request.error || new Error('Could not open local database')); };
    request.onblocked = () => { connection = null; reject(new Error('Database upgrade is blocked by another open Arena tab. Close the older tab and reload.')); };
  });
  return connection;
}

export function upgradeDatabase(db, upgradeTransaction, oldVersion) {
  if (oldVersion < 1) {
    for (const name of ['exams', 'attempts', 'drafts', 'recordings', 'sessions', 'settings', 'review']) {
      const keyPath = name === 'settings' ? 'key' : 'id';
      const indexes = name === 'attempts'
        ? [['examId', 'examId'], ['startedAt', 'startedAt']]
        : name === 'recordings'
          ? [['taskId', 'taskId'], ['createdAt', 'createdAt']]
          : [];
      createStore(db, upgradeTransaction, name, keyPath, indexes);
    }
  }
  if (oldVersion < 2) {
    createStore(db, upgradeTransaction, 'documents', 'id', [
      ['examId', 'examId'], ['importedAt', 'importedAt']
    ]);
    createStore(db, upgradeTransaction, 'annotations', 'id', [
      ['documentId', 'documentId'], ['pageKey', ['documentId', 'page']]
    ]);
  }
  if (oldVersion < 3) {
    createStore(db, upgradeTransaction, 'mistakes', 'id', [
      ['status', 'status'], ['examId', 'examId'], ['skill', 'skill'], ['questionType', 'questionType'], ['lastErrorAt', 'lastErrorAt'], ['nextReviewAt', 'nextReviewAt']
    ]);
    createStore(db, upgradeTransaction, 'mistakeEvents', 'id', [
      ['mistakeId', 'mistakeId'], ['attemptId', 'attemptId'], ['createdAt', 'createdAt'], ['eventType', 'eventType']
    ]);
  }
  if (oldVersion < 4) {
    createStore(db, upgradeTransaction, 'wallets', 'id');
    createStore(db, upgradeTransaction, 'coinTransactions', 'id', [
      ['createdAt', 'createdAt'], ['sourceType', 'sourceType'], ['type', 'type']
    ]);
    createStore(db, upgradeTransaction, 'shopItems', 'id', [
      ['category', 'category'], ['slot', 'slot']
    ]);
    createStore(db, upgradeTransaction, 'inventory', 'id', [
      ['category', 'category'], ['ownedAt', 'ownedAt']
    ]);
    createStore(db, upgradeTransaction, 'milestones', 'id', [
      ['kind', 'kind'], ['createdAt', 'createdAt']
    ]);
  }
}

export async function all(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error);
  });
}
export async function get(storeName, id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(id);
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
export async function put(storeName, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve(value); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export async function writeBatch(operations) {
  if (!Array.isArray(operations) || !operations.length) return;
  const db = await openDb();
  const names = [...new Set(operations.map(operation => operation.store))];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    try {
      for (const operation of operations) {
        const store = tx.objectStore(operation.store);
        if (operation.type === 'delete') store.delete(operation.key);
        else if (operation.type === 'add') store.add(operation.value);
        else if (operation.type === 'put') store.put(operation.value);
        else throw new TypeError(`Unsupported database operation: ${operation.type}`);
      }
    } catch (error) {
      tx.abort();
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Database transaction was aborted'));
  });
}
export async function commitAttemptWithMistakes(attempt, events, transition, rewardSelector, dailyCap = 35) {
  if (!attempt?.id || !Array.isArray(events) || typeof transition !== 'function') throw new TypeError('A completed attempt, event list, and transition function are required.');
  const uniqueEvents=[...new Map(events.map(event=>[event.id,event])).values()];
  const db=await openDb();
  return new Promise((resolve,reject)=>{
    const utilityUses=Array.isArray(attempt.utilityUses)?attempt.utilityUses:[];
    const names=['attempts','mistakes','mistakeEvents'];
    if(typeof rewardSelector==='function')names.push('wallets','coinTransactions');
    if(utilityUses.length)names.push('inventory');
    const tx=db.transaction(names,'readwrite');
    const attempts=tx.objectStore('attempts');
    const mistakes=tx.objectStore('mistakes');
    const mistakeEvents=tx.objectStore('mistakeEvents');
    const inventory=utilityUses.length?tx.objectStore('inventory'):null;
    const applied=[];
    const appliedEvents=[];
    const applyRewards=()=>{
      if(typeof rewardSelector!=='function')return;
      let rewards=[];
      try{rewards=rewardSelector(attempt,appliedEvents)||[];}catch(error){try{tx.abort();}catch{}reject(error);return;}
      const ledger=tx.objectStore('coinTransactions');const wallets=tx.objectStore('wallets');
      const applyAt=index=>{
        if(index>=rewards.length)return;
        const reward=rewards[index];
        const priorReward=ledger.get(reward.id);
        priorReward.onsuccess=()=>{
          if(priorReward.result){applyAt(index+1);return;}
          const walletRequest=wallets.get('primary');
          walletRequest.onsuccess=()=>{
            const wallet=walletRequest.result||{id:'primary',balance:0,totalEarned:0,totalSpent:0};
            const write=(amount)=>{
              const now=Number(reward.createdAt)||attempt.finishedAt||Date.now();
              const transaction={...reward,amount,requestedAmount:reward.amount,createdAt:now};
              wallet.balance=Math.max(0,Number(wallet.balance||0)+amount);
              wallet.totalEarned=Number(wallet.totalEarned||0)+Math.max(0,amount);
              wallet.totalSpent=Number(wallet.totalSpent||0)+Math.max(0,-amount);
              wallet.updatedAt=now;
              wallets.put(wallet);ledger.add(transaction);applyAt(index+1);
            };
            if(reward.amount>0){
              const allRequest=ledger.getAll();
              allRequest.onsuccess=()=>{
                const date=new Date(Number(reward.createdAt)||attempt.finishedAt||Date.now()).toDateString();
                const earned=allRequest.result.filter(item=>item.amount>0&&new Date(item.createdAt).toDateString()===date).reduce((sum,item)=>sum+item.amount,0);
                const capped=Math.min(Math.max(0,Math.floor(reward.amount)),Math.max(0,Math.floor(Number(dailyCap)||35)-earned));
                if(capped<=0){applyAt(index+1);return;}
                write(capped);
              };
              allRequest.onerror=()=>{try{tx.abort();}catch{}reject(allRequest.error||new Error('Could not check daily coin limit.'));};
            } else write(Math.trunc(reward.amount||0));
          };
          walletRequest.onerror=()=>{try{tx.abort();}catch{}reject(walletRequest.error||new Error('Could not read coin wallet.'));};
        };
        priorReward.onerror=()=>{try{tx.abort();}catch{}reject(priorReward.error||new Error('Could not check duplicate coin reward.'));};
      };
      applyAt(0);
    };
    let pending=uniqueEvents.length;
    const eventDone=()=>{pending--;if(pending===0)applyRewards();};
    attempts.put(attempt);
    const consumeUtilityAt=index=>{
      if(index>=utilityUses.length)return;
      const use=utilityUses[index];
      const request=inventory.get(use.id);
      request.onsuccess=()=>{
        const record=request.result;
        const quantity=Math.max(0,Number(record?.quantity)||0);
        const required=Math.max(1,Math.floor(Number(use.quantity)||1));
        if(quantity<required){try{tx.abort();}catch{}reject(new Error('The selected practice utility is no longer in your inventory. The attempt was not submitted.'));return;}
        if(quantity===required)inventory.delete(use.id);
        else inventory.put({...record,quantity:quantity-required,updatedAt:Date.now()});
        consumeUtilityAt(index+1);
      };
      request.onerror=()=>{try{tx.abort();}catch{}reject(request.error||new Error('Could not check practice utility inventory.'));};
    };
    consumeUtilityAt(0);
    if(!pending)applyRewards();
    try {
      for(const event of uniqueEvents){
        const prior=mistakeEvents.get(event.id);
        prior.onsuccess=()=>{
          if(prior.result){eventDone();return;}
          const existingRequest=mistakes.get(event.mistakeId);
          existingRequest.onsuccess=()=>{
            try {
              const outcome=transition(existingRequest.result,event);
              const next=outcome?.mistake||outcome;
              const eventToStore=outcome?.event||event;
              if(!next||next.id!==event.mistakeId)throw new Error('Mistake transition returned an invalid record.');
              mistakeEvents.add(eventToStore);
              mistakes.put(next);
              applied.push(eventToStore.id);
              appliedEvents.push(eventToStore);
              eventDone();
            } catch(error) { try{tx.abort();}catch{} reject(error); }
          };
          existingRequest.onerror=()=>{try{tx.abort();}catch{}reject(existingRequest.error||new Error('Could not read the existing mistake record.'));};
        };
        prior.onerror=()=>{try{tx.abort();}catch{}reject(prior.error||new Error('Could not check for a duplicate mistake event.'));};
      }
    } catch(error) { try{tx.abort();}catch{} reject(error); return; }
    tx.oncomplete=()=>resolve({ applied });
    tx.onerror=()=>reject(tx.error||new Error('Attempt and mistake transaction failed.'));
    tx.onabort=()=>reject(tx.error||new Error('Attempt and mistake transaction was aborted.'));
  });
}
export async function applyCoinTransaction(entry, dailyCap = 35) {
  if (!entry?.id || !Number.isFinite(Number(entry.amount))) throw new TypeError('A coin transaction ID and amount are required.');
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['wallets', 'coinTransactions'], 'readwrite');
    const wallets = tx.objectStore('wallets');
    const ledger = tx.objectStore('coinTransactions');
    let result = null;
    const duplicate = ledger.get(entry.id);
    duplicate.onsuccess = () => {
      if (duplicate.result) { result = { applied:false, duplicate:true, wallet:null, transaction:duplicate.result }; return; }
      const walletRequest = wallets.get('primary');
      walletRequest.onsuccess = () => {
        const wallet = walletRequest.result || { id:'primary', balance:0, totalEarned:0, totalSpent:0 };
        const requested = Math.trunc(Number(entry.amount));
        const finish = earnedToday => {
          const amount = requested > 0 ? Math.min(requested, Math.max(0, Math.trunc(dailyCap) - earnedToday)) : requested;
          if (amount < 0 && wallet.balance < -amount) { result = { applied:false, insufficient:true, wallet, transaction:null }; return; }
          const transaction = { ...entry, amount, requestedAmount:requested, createdAt:Number(entry.createdAt) || Date.now() };
          wallet.balance = Math.max(0, Number(wallet.balance || 0) + amount);
          wallet.totalEarned = Number(wallet.totalEarned || 0) + Math.max(0, amount);
          wallet.totalSpent = Number(wallet.totalSpent || 0) + Math.max(0, -amount);
          wallet.updatedAt = transaction.createdAt;
          wallets.put(wallet); ledger.add(transaction);
          result = { applied:true, duplicate:false, wallet, transaction };
        };
        if (requested > 0) {
          const allRequest = ledger.getAll();
          allRequest.onsuccess = () => {
            const today = new Date(Number(entry.createdAt) || Date.now()).toDateString();
            const earnedToday = allRequest.result.filter(item => item.amount > 0 && new Date(item.createdAt).toDateString() === today).reduce((sum, item) => sum + item.amount, 0);
            finish(earnedToday);
          };
          allRequest.onerror = () => { try { tx.abort(); } catch {} reject(allRequest.error || new Error('Could not check today’s coin limit.')); };
        } else finish(0);
      };
      walletRequest.onerror = () => { try { tx.abort(); } catch {} reject(walletRequest.error || new Error('Could not read the coin wallet.')); };
    };
    duplicate.onerror = () => { try { tx.abort(); } catch {} reject(duplicate.error || new Error('Could not check for an existing coin transaction.')); };
    tx.oncomplete = () => resolve(result || { applied:false, wallet:null, transaction:null });
    tx.onerror = () => reject(tx.error || new Error('Coin transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Coin transaction was aborted.'));
  });
}
export async function consumePracticeUtility(itemId, activeAttempt) {
  if(!itemId||!activeAttempt?.id)throw new TypeError('An inventory item and active practice attempt are required.');
  const db=await openDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['inventory','sessions'],'readwrite');
    const inventory=tx.objectStore('inventory');
    let result=null;
    const request=inventory.get(itemId);
    request.onsuccess=()=>{
      const record=request.result;
      const quantity=Math.max(0,Number(record?.quantity)||0);
      if(quantity<1){result={consumed:false,quantity:0};return;}
      if(quantity===1)inventory.delete(itemId);
      else inventory.put({...record,quantity:quantity-1,updatedAt:Date.now()});
      tx.objectStore('sessions').put({...activeAttempt,id:'active-attempt'});
      result={consumed:true,quantity:quantity-1};
    };
    request.onerror=()=>{try{tx.abort();}catch{}reject(request.error||new Error('Could not consume the practice utility.'));};
    tx.oncomplete=()=>resolve(result||{consumed:false,quantity:0});
    tx.onerror=()=>reject(tx.error||new Error('Utility use could not be saved.'));
    tx.onabort=()=>reject(tx.error||new Error('Utility use was cancelled.'));
  });
}
export async function purchaseShopItem(item, transactionId) {
  if (!item?.id || !transactionId || !Number.isFinite(Number(item.price))) throw new TypeError('A catalogue item and transaction ID are required.');
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['wallets', 'coinTransactions', 'inventory'], 'readwrite');
    const wallets = tx.objectStore('wallets');
    const ledger = tx.objectStore('coinTransactions');
    const inventoryStore = tx.objectStore('inventory');
    let result = null;
    const prior = ledger.get(transactionId);
    prior.onsuccess = () => {
      if (prior.result) { result = { purchased:false, duplicate:true, wallet:null, inventory:null }; return; }
      const ownedRequest = inventoryStore.get(item.id);
      ownedRequest.onsuccess = () => {
        const existing = ownedRequest.result;
        const quantity = Number(existing?.quantity || 0);
        const maxQuantity = Number(item.maxQuantity || 1);
        if (item.category !== 'utility' && quantity > 0) { result = { purchased:false, alreadyOwned:true, wallet:null, inventory:existing }; return; }
        if (quantity >= maxQuantity) { result = { purchased:false, inventoryFull:true, wallet:null, inventory:existing }; return; }
        const walletRequest = wallets.get('primary');
        walletRequest.onsuccess = () => {
          const wallet = walletRequest.result || { id:'primary', balance:0, totalEarned:0, totalSpent:0 };
          const price = Math.max(0, Math.floor(Number(item.price)));
          if (wallet.balance < price) { result = { purchased:false, insufficient:true, wallet, inventory:existing }; return; }
          const now = Date.now();
          const inventory = { ...(existing || {}), id:item.id, itemId:item.id, category:item.category, slot:item.slot || null, quantity:quantity + 1, ownedAt:existing?.ownedAt || now, updatedAt:now, ...(item.category === 'utility' ? {} : { equipped:existing?.equipped || false }) };
          const transaction = { id:transactionId, type:'purchase', amount:-price, requestedAmount:-price, reason:`Purchased ${item.name}`, sourceType:'shop', sourceId:item.id, createdAt:now };
          wallet.balance -= price; wallet.totalSpent = Number(wallet.totalSpent || 0) + price; wallet.updatedAt = now;
          wallets.put(wallet); inventoryStore.put(inventory); ledger.add(transaction);
          result = { purchased:true, wallet, inventory, transaction };
        };
        walletRequest.onerror = () => { try { tx.abort(); } catch {} reject(walletRequest.error || new Error('Could not read the coin wallet.')); };
      };
      ownedRequest.onerror = () => { try { tx.abort(); } catch {} reject(ownedRequest.error || new Error('Could not read item inventory.')); };
    };
    prior.onerror = () => { try { tx.abort(); } catch {} reject(prior.error || new Error('Could not check purchase history.')); };
    tx.oncomplete = () => resolve(result || { purchased:false, wallet:null, inventory:null });
    tx.onerror = () => reject(tx.error || new Error('Shop purchase failed.'));
    tx.onabort = () => reject(tx.error || new Error('Shop purchase was aborted.'));
  });
}
export async function remove(storeName, id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite'); tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}
export async function replaceAll(storeName, values) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite'); const store = tx.objectStore(storeName); store.clear();
    for (const value of values) store.put(value);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export async function clearStore(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite'); tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}
export async function replaceMany(data) {
  const db = await openDb(); const names = Object.keys(data);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) { const store=tx.objectStore(name); store.clear(); for (const value of data[name] || []) store.put(value); }
    tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
  });
}
export async function storageEstimate() {
  try { return await navigator.storage?.estimate?.() || null; } catch { return null; }
}
