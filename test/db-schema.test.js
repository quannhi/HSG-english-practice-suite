import test from 'node:test';
import assert from 'node:assert/strict';
import { upgradeDatabase } from '../src/db.js';

class FakeStore {
  constructor(keyPath) {
    this.keyPath = keyPath;
    this.indexes = new Map();
    this.indexNames = { contains: name => this.indexes.has(name) };
    this.records = new Map();
  }
  createIndex(name, path, options) {
    this.indexes.set(name, { path, options });
    return this.indexes.get(name);
  }
}

class FakeDatabase {
  constructor() {
    this.stores = new Map();
    this.objectStoreNames = { contains: name => this.stores.has(name) };
  }
  createObjectStore(name, { keyPath }) {
    const store = new FakeStore(keyPath);
    this.stores.set(name, store);
    return store;
  }
}

class FakeUpgradeTransaction {
  constructor(db) { this.db = db; }
  objectStore(name) { return this.db.stores.get(name); }
}
function databaseAtVersion(version) {
  const db=new FakeDatabase();
  const add=(name,keyPath,indexes=[])=>{const store=db.createObjectStore(name,{keyPath});for(const [index,path,options]of indexes)store.createIndex(index,path,options);};
  for(const name of ['exams','attempts','drafts','recordings','sessions','settings','review']){
    add(name,name==='settings'?'key':'id',name==='attempts'?[['examId','examId'],['startedAt','startedAt']]:name==='recordings'?[['taskId','taskId'],['createdAt','createdAt']]:[]);
  }
  if(version>=2){add('documents','id',[['examId','examId'],['importedAt','importedAt']]);add('annotations','id',[['documentId','documentId'],['pageKey',['documentId','page']]]);}
  if(version>=3){add('mistakes','id',[['status','status'],['examId','examId'],['skill','skill'],['questionType','questionType'],['lastErrorAt','lastErrorAt'],['nextReviewAt','nextReviewAt']]);add('mistakeEvents','id',[['mistakeId','mistakeId'],['attemptId','attemptId'],['createdAt','createdAt'],['eventType','eventType']]);}
  return db;
}

test('fresh database setup creates existing, PDF, Mistake Bank, and economy stores with indexes', () => {
  const db = new FakeDatabase();
  upgradeDatabase(db, new FakeUpgradeTransaction(db), 0);
  assert.deepEqual([...db.stores.keys()], [
    'exams', 'attempts', 'drafts', 'recordings', 'sessions', 'settings', 'review', 'documents', 'annotations', 'mistakes', 'mistakeEvents', 'wallets', 'coinTransactions', 'shopItems', 'inventory', 'milestones'
  ]);
  assert.equal(db.stores.get('settings').keyPath, 'key');
  assert.deepEqual(db.stores.get('documents').indexes.get('examId').path, 'examId');
  assert.deepEqual(db.stores.get('documents').indexes.get('importedAt').path, 'importedAt');
  assert.deepEqual(db.stores.get('annotations').indexes.get('pageKey').path, ['documentId', 'page']);
  assert.deepEqual(db.stores.get('mistakes').indexes.get('status').path, 'status');
  assert.deepEqual(db.stores.get('mistakeEvents').indexes.get('attemptId').path, 'attemptId');
  assert.equal(db.stores.get('wallets').keyPath,'id');
  assert.deepEqual(db.stores.get('coinTransactions').indexes.get('createdAt').path,'createdAt');
  assert.deepEqual(db.stores.get('shopItems').indexes.get('category').path,'category');
  assert.deepEqual(db.stores.get('inventory').indexes.get('ownedAt').path,'ownedAt');
});

test('version one upgrade adds PDF, Mistake Bank, and economy stores while preserving records', () => {
  const db = databaseAtVersion(1);
  const savedExam = { id: 'existing-paper', title: 'Saved paper' };
  db.stores.get('exams').records.set(savedExam.id, savedExam);
  upgradeDatabase(db, new FakeUpgradeTransaction(db), 1);
  assert.equal(db.stores.get('exams').records.get(savedExam.id), savedExam);
  assert.ok(db.stores.has('documents'));
  assert.ok(db.stores.has('annotations'));
  assert.ok(db.stores.has('mistakes'));
  assert.ok(db.stores.has('mistakeEvents'));
  assert.ok(db.stores.has('wallets'));
  assert.ok(db.stores.has('inventory'));
  assert.equal(db.stores.get('attempts').indexes.has('examId'), true);
});

test('version two upgrade adds Mistake Bank and economy stores while preserving PDFs', () => {
  const db = databaseAtVersion(2);
  const savedPdf = { id:'pdf-1', examId:'existing-paper' };
  db.stores.get('documents').records.set(savedPdf.id, savedPdf);
  upgradeDatabase(db, new FakeUpgradeTransaction(db), 2);
  assert.equal(db.stores.get('documents').records.get(savedPdf.id), savedPdf);
  assert.ok(db.stores.has('mistakes'));
  assert.ok(db.stores.has('mistakeEvents'));
  assert.ok(db.stores.has('coinTransactions'));
  assert.ok(db.stores.has('inventory'));
});

test('version three upgrade adds currency and personalisation stores without replacing previous data', () => {
  const db = databaseAtVersion(3);
  const savedMistake={id:'saved-mistake',status:'urgent'};
  db.stores.get('mistakes').records.set(savedMistake.id,savedMistake);
  upgradeDatabase(db,new FakeUpgradeTransaction(db),3);
  assert.equal(db.stores.get('mistakes').records.get(savedMistake.id),savedMistake);
  for(const name of ['wallets','coinTransactions','shopItems','inventory','milestones'])assert.ok(db.stores.has(name));
});
