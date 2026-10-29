import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/src/core/browser-compat.js',import.meta.url),'utf8');
test('older Android page and worker realms get array lookup support',()=>{
 const realm=vm.createContext({});vm.runInContext('delete Array.prototype.at; delete Array.prototype.findLast;',realm);vm.runInContext(source,realm);
 assert.equal(vm.runInContext('[1,2,3].at(-1)',realm),3);
 assert.equal(vm.runInContext('[1,2,3].at(-4)',realm),undefined);
 assert.equal(vm.runInContext('[1,2,3].at(NaN)',realm),1);
 assert.equal(vm.runInContext('[1,2,3].at(1.9)',realm),2);
 assert.equal(vm.runInContext('[1,2,3].at(Infinity)',realm),undefined);
 assert.equal(vm.runInContext('[1,2,3].findLast(value=>value<3)',realm),2);
 assert.equal(vm.runInContext('[1,2].findLast(function(value){return value===this.match},{match:1})',realm),1);
 assert.equal(vm.runInContext('Object.keys(Array.prototype).includes("at")',realm),false);
 assert.throws(()=>vm.runInContext('[1].findLast(null)',realm),/Predicate/);
});
test('current browsers retain their native methods',()=>{
 const realm=vm.createContext({});vm.runInContext('globalThis.nativeAt=Array.prototype.at;globalThis.nativeFindLast=Array.prototype.findLast;',realm);vm.runInContext(source,realm);
 assert.equal(vm.runInContext('Array.prototype.at===nativeAt && Array.prototype.findLast===nativeFindLast',realm),true);
});
