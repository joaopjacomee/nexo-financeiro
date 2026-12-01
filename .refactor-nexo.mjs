import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import postcss from 'postcss';
const root=process.cwd();
const read=(p)=>fs.readFileSync(path.join(root,p),'utf8');
const write=(p,c)=>{const a=path.join(root,p);fs.mkdirSync(path.dirname(a),{recursive:true});fs.writeFileSync(a,c);};
const remove=(p)=>{const a=path.join(root,p);if(fs.existsSync(a))fs.rmSync(a,{recursive:true,force:true});};
const cp=ts.findConfigFile(root,ts.sys.fileExists,'tsconfig.app.json');
if(!cp)throw new Error('tsconfig.app.json não encontrado.');
const cfg=ts.readConfigFile(cp,ts.sys.readFile);
if(cfg.error)throw new Error(ts.flattenDiagnosticMessageText(cfg.error.messageText,'\n'));
const parsed=ts.parseJsonConfigFileContent(cfg.config,ts.sys,root);
const program=ts.createProgram({rootNames:parsed.fileNames,options:parsed.options});
const checker=program.getTypeChecker();
function sfFor(p){const a=path.resolve(root,p);const f=program.getSourceFiles().find(x=>path.resolve(x.fileName)===a);if(!f)throw new Error('Arquivo não carregado: '+p);return f;}
function namesOf(s){
 if(ts.isFunctionDeclaration(s)||ts.isClassDeclaration(s)||ts.isInterfaceDeclaration(s)||ts.isTypeAliasDeclaration(s)||ts.isEnumDeclaration(s))return s.name?[{name:s.name.text,node:s.name}]:[];
 if(ts.isVariableStatement(s))return s.declarationList.declarations.map(d=>{if(!ts.isIdentifier(d.name))throw new Error('Declaração destruturada no escopo superior.');return{name:d.name.text,node:d.name};});
 return [];
}
function isType(r){return ts.isTypeAliasDeclaration(r.statement)||ts.isInterfaceDeclaration(r.statement);}
function modifiers(n){return ts.canHaveModifiers(n)?(ts.getModifiers(n)??[]):[];}
function renderExport(r,sf){const t=r.statement.getText(sf);return modifiers(r.statement).some(x=>x.kind===ts.SyntaxKind.ExportKeyword)?t:'export '+t;}
function importDeclOf(d){if(ts.isImportSpecifier(d))return d.parent.parent.parent;if(ts.isNamespaceImport(d))return d.parent.parent;if(ts.isImportClause(d))return d.parent;return undefined;}
function bindingOf(d){if(ts.isImportSpecifier(d)||ts.isNamespaceImport(d))return d.name.text;if(ts.isImportClause(d)&&d.name)return d.name.text;return undefined;}
function originalImport(source,spec){
 if(!spec.startsWith('.'))return spec;
 if(source==='src/App.tsx'&&spec==='./FinanceExtras')return 'src/features/extras';
 if(spec==='./lib/operations')return 'src/lib/operations';
 return path.posix.normalize(path.posix.join(path.posix.dirname(source),spec)).replace(/\.(tsx?|jsx?)$/,'');
}
function importPath(target,dest){
 let t=target.replace(/\.(tsx?|jsx?)$/,'');
 if(t.endsWith('/index'))t=t.slice(0,-6);
 if(t==='src/components/ui/kit')t='src/components/ui';
 let r=path.posix.relative(path.posix.dirname(dest),t);
 if(!r.startsWith('.'))r='./'+r;
 return r;
}
function buildModules(sourcePath,destinations,assignment){
 const sf=sfFor(sourcePath), records=[], symbolMap=new Map();
 for(const statement of sf.statements){
  const names=namesOf(statement);if(!names.length)continue;
  const targets=names.map(x=>assignment[x.name]);
  if(targets.some(x=>!x))throw new Error('Declarações sem destino em '+sourcePath+': '+names.filter(x=>!assignment[x.name]).map(x=>x.name).join(', '));
  if(new Set(targets).size!==1)throw new Error('Declaração com destinos incompatíveis: '+names.map(x=>x.name).join(', '));
  const record={statement,names,destination:targets[0]};records.push(record);
  for(const item of names){const sym=checker.getSymbolAtLocation(item.node);if(sym)symbolMap.set(sym,{name:item.name,destination:record.destination,typeOnly:isType(record)});}
 }
 const used=new Map(),cross=new Map(),graph=new Map();
 function addCross(from,to,name,type){
  if(!cross.has(from))cross.set(from,new Map());
  if(!cross.get(from).has(to))cross.get(from).set(to,{values:new Set(),types:new Set()});
  cross.get(from).get(to)[type?'types':'values'].add(name);
 }
 for(const record of records){
  if(!used.has(record.destination))used.set(record.destination,new Set());
  if(!graph.has(record.destination))graph.set(record.destination,new Set());
  function visit(n){
   if(ts.isIdentifier(n)){
    const sym=checker.getSymbolAtLocation(n);
    if(sym){
     const top=symbolMap.get(sym);
     if(top&&top.destination!==record.destination){addCross(record.destination,top.destination,top.name,top.typeOnly);graph.get(record.destination).add(top.destination);}
     for(const d of (sym.declarations??[])){const b=bindingOf(d);if(b&&importDeclOf(d))used.get(record.destination).add(b);}
    }
   }
   ts.forEachChild(n,visit);
  }
  visit(record.statement);
 }
 function sourceImports(dest,destPath){
  const required=used.get(dest)??new Set(),out=[];
  for(const decl of sf.statements.filter(ts.isImportDeclaration)){
   const clause=decl.importClause;
   if(!clause){out.push(decl.getText(sf));continue;}
   const bindings=[];
   if(clause.name)bindings.push(clause.name.text);
   if(clause.namedBindings&&ts.isNamespaceImport(clause.namedBindings))bindings.push(clause.namedBindings.name.text);
   if(clause.namedBindings&&ts.isNamedImports(clause.namedBindings))clause.namedBindings.elements.forEach(x=>bindings.push(x.name.text));
   if(!bindings.some(x=>required.has(x)))continue;
   let text=decl.getText(sf);const spec=decl.moduleSpecifier.text;
   if(spec.startsWith('.')){
    const next=importPath(originalImport(sourcePath,spec),destPath);
    const quoted=decl.moduleSpecifier.getText(sf);
    text=text.split(quoted).join(quoted[0]+next+quoted[0]);
   }
   out.push(text);
  }
  return out;
 }
 const outputs={};
 for(const dest of destinations){
  const selected=records.filter(r=>r.destination===dest);if(!selected.length)throw new Error('Módulo vazio: '+dest);
  const imports=sourceImports(dest,dest);
  for(const [target,symbols] of [...(cross.get(dest)??new Map()).entries()].sort((a,b)=>a[0].localeCompare(b[0]))){
   const from=importPath(target,dest),values=[...symbols.values].sort(),types=[...symbols.types].sort();
   if(values.length)imports.push('import { '+values.join(', ')+' } from '+JSON.stringify(from)+';');
   if(types.length)imports.push('import type { '+types.join(', ')+' } from '+JSON.stringify(from)+';');
  }
  outputs[dest]=[...new Set(imports)].join('\n')+'\n\n'+selected.map(r=>renderExport(r,sf)).join('\n\n')+'\n';
 }
 return{outputs,graph,records};
}
function assertAcyclic(graph,label){
 const visiting=new Set(),done=new Set(),stack=[];
 function walk(n){
  if(visiting.has(n)){const i=stack.indexOf(n);throw new Error('Ciclo em '+label+': '+stack.slice(i).concat(n).join(' -> '));}
  if(done.has(n))return;
  visiting.add(n);stack.push(n);for(const c of graph.get(n)??[])walk(c);stack.pop();visiting.delete(n);done.add(n);
 }
 for(const n of graph.keys())walk(n);
}
function writeOutputs(outputs){for(const [p,c]of Object.entries(outputs))write(p,c);}

const appMap={
 navGroups:'src/app/navigation.ts',pageTitles:'src/app/navigation.ts',COLORS:'src/components/charts/palette.ts',
 PRIVATE_SECTIONS_SESSION_KEY:'src/app/privateSections.ts',PRIVATE_SECTIONS_ACCESS_CODE:'src/app/privateSections.ts',
 Snapshot:'src/app/types.ts',emptySnapshot:'src/app/App.tsx',
 HISTORY_TABLES:'src/app/history.ts',HistoryTableName:'src/app/history.ts',HistorySnapshot:'src/app/history.ts',
 captureHistorySnapshot:'src/app/history.ts',restoreHistorySnapshot:'src/app/history.ts',
 App:'src/app/App.tsx',CommonProps:'src/app/types.ts',
 MultiSelectFilter:'src/components/ui/kit.tsx',PageHeading:'src/components/ui/kit.tsx',
 evaluateMoneyExpression:'src/components/ui/kit.tsx',normalizedPlainMoney:'src/components/ui/kit.tsx',normalizedMoneyInput:'src/components/ui/kit.tsx',
 MoneyInput:'src/components/ui/kit.tsx',Button:'src/components/ui/kit.tsx',Panel:'src/components/ui/kit.tsx',PanelHeader:'src/components/ui/kit.tsx',
 StatCard:'src/components/ui/kit.tsx',MoneyText:'src/components/ui/kit.tsx',MonthSelector:'src/components/ui/kit.tsx',Field:'src/components/ui/kit.tsx',
 Modal:'src/components/ui/kit.tsx',EmptyState:'src/components/ui/kit.tsx',TableEmpty:'src/components/ui/kit.tsx',StatusPill:'src/components/ui/kit.tsx',
 Dashboard:'src/features/overview.tsx',MonthsPage:'src/features/overview.tsx',
 TransactionsPage:'src/features/transactions.tsx',TransactionModal:'src/features/transactions.tsx',
 CategoriesPage:'src/features/categories.tsx',
 AccountsPage:'src/features/accounts.tsx',TransferHistory:'src/features/accounts.tsx',BankLogo:'src/features/accounts.tsx',AccountModal:'src/features/accounts.tsx',
 CardsPage:'src/features/cards.tsx',CardModal:'src/features/cards.tsx',suggestFirstInvoiceMonth:'src/lib/month.ts',
 DebtLinkDraft:'src/components/forms/DebtLinksEditor.tsx',DebtLinksEditor:'src/components/forms/DebtLinksEditor.tsx',
 PurchaseModal:'src/features/cards.tsx',PurchaseEditModal:'src/features/cards.tsx',InvoicesPage:'src/features/cards.tsx',
 InvoicePaymentModal:'src/features/cards.tsx',InstallmentsPage:'src/features/cards.tsx',
 DebtorsPage:'src/features/debtors.tsx',DebtorModal:'src/features/debtors.tsx',DebtorEditModal:'src/features/debtors.tsx',ReceiveDebtorModal:'src/features/debtors.tsx',
 ReservesPage:'src/features/reserves.tsx',ReserveModal:'src/features/reserves.tsx',previousCompletedMonth:'src/features/reserves.tsx',
 ReserveClosingModal:'src/features/reserves.tsx',ReserveMovementModal:'src/features/reserves.tsx',
 WishlistPage:'src/features/wishlist.tsx',ReportsPage:'src/features/reports.tsx',ForecastPage:'src/features/forecast.tsx',
 addMonths:'src/lib/month.ts',PatrimonyPage:'src/features/patrimony.tsx',SettingsPage:'src/features/settings.tsx',
 downloadFile:'src/lib/download.ts',downloadReportCsv:'src/features/reports.tsx',downloadReportExcel:'src/features/reports.tsx',escapeHtml:'src/features/reports.tsx'
};
const appDest=[...new Set(Object.values(appMap))];
const appResult=buildModules('src/App.tsx',appDest,appMap);
assertAcyclic(appResult.graph,'App.tsx');writeOutputs(appResult.outputs);
write('src/lib/month.ts','import type { Card } from "../types";\n\n'+
 'export function addMonths(month: string, offset: number) { const [year,m] = month.split("-").map(Number); const date = new Date(year,m-1+offset,1); return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0"); }\n\n'+
 'export function suggestFirstInvoiceMonth(purchaseDate: string, card?: Card) {\n const purchasedMonth=purchaseDate.slice(0,7);\n const purchaseDay=Number(purchaseDate.slice(8,10));\n return card&&purchaseDay>card.closingDay?addMonths(purchasedMonth,1):purchasedMonth;\n}\n');
write('src/lib/download.ts','export function downloadFile(content:string,filename:string,mime:string){const blob=new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download=filename;link.click();URL.revokeObjectURL(url);}\n');
write('src/app/HeaderClock.tsx',[
 "import { useEffect, useState } from 'react';",'',
 'export default function HeaderClock(){',
 ' const [currentClock,setCurrentClock]=useState(()=>new Date());',
 ' useEffect(()=>{const timer=window.setInterval(()=>setCurrentClock(new Date()),1000);return()=>window.clearInterval(timer);},[]);',
 ' return <div className="header-clock" aria-live="off"><strong>{currentClock.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"})}</strong><span>{currentClock.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"short",year:"numeric"})}</span></div>;',
 '}',''
].join('\n'));
let app=read('src/app/App.tsx');
const clockBlock=/const \[currentClock, setCurrentClock\] = useState\(\(\) => new Date\(\)\);\s*useEffect\(\(\) => \{\s*const timer = window\.setInterval\(\(\) => setCurrentClock\(new Date\(\)\), 1000\);\s*return \(\) => window\.clearInterval\(timer\);\s*\}, \[\]\);\s*/;
if(!clockBlock.test(app))throw new Error('Relógio não localizado em App.');
app=app.replace(clockBlock,'');
const clockMarkup=/<div className="header-clock" aria-live="off"><strong>\{currentClock\.toLocaleTimeString\('pt-BR', \{ hour: '2-digit', minute: '2-digit', second: '2-digit' \}\)\}<\/strong><span>\{currentClock\.toLocaleDateString\('pt-BR', \{ weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' \}\)\}<\/span><\/div>/;
if(!clockMarkup.test(app))throw new Error('Relógio no cabeçalho não localizado.');
app=app.replace(clockMarkup,'<HeaderClock />')
 .replace('FINANÇAS PESSOAIS','Finanças pessoais')
 .replace('NEXO · VERSÃO 1.0.0','Nexo · versão 1.0.0')
 .replace('ESPAÇO FINANCEIRO','Espaço financeiro')
 .replace('pageTitles[page].toUpperCase()','pageTitles[page]')
 .replace(/^import /m,"import HeaderClock from './HeaderClock';\nimport ");
write('src/app/App.tsx',app);
let nav=read('src/app/navigation.ts');
for(const [a,b]of [['VISÃO GERAL','Visão geral'],['MOVIMENTAÇÕES','Movimentações'],['CONTAS E CARTÕES','Contas e cartões'],['ORGANIZAÇÃO','Organização'],['ANÁLISES','Análises'],['SISTEMA','Sistema']])nav=nav.replaceAll("'"+a+"'", "'"+b+"'");
write('src/app/navigation.ts',nav);
write('src/app/privateSections.ts','// O código XOTA controla apenas a ativação local destas seções; não é uma barreira de segurança e não protege dados sensíveis.\n'+read('src/app/privateSections.ts'));
let ui=read('src/components/ui/kit.tsx').replace('<div className="eyebrow">NEXO · CADASTRO</div>','');
if(ui.includes('NEXO · CADASTRO'))throw new Error('Rótulo NEXO · CADASTRO permaneceu no Modal.');
write('src/components/ui/kit.tsx',ui);
write('src/components/ui/index.ts',"export * from './kit';\n");
write('src/components/forms/index.ts',"export * from './DebtLinksEditor';\n");
write('src/components/charts/index.ts',"export * from './palette';\n");

const extraMap={
 ExtraData:'src/features/extras/kit.tsx',ExtraProps:'src/features/extras/kit.tsx',FrequencyValue:'src/features/extras/kit.tsx',
 frequencyLabels:'src/features/extras/kit.tsx',Heading:'src/features/extras/kit.tsx',Panel:'src/features/extras/kit.tsx',
 MonthControl:'src/features/extras/kit.tsx',shiftMonth:'src/features/extras/kit.tsx',field:'src/features/extras/kit.tsx',
 MoneyField:'src/features/extras/kit.tsx',amountText:'src/features/extras/kit.tsx',
 RecurringTransactionsPage:'src/features/extras/recurring.tsx',
 CalendarEvent:'src/features/extras/calendar.tsx',FinancialCalendarPage:'src/features/extras/calendar.tsx',
 MonthComparisonPage:'src/features/extras/comparison.tsx',TransactionTemplatesPage:'src/features/extras/templates.tsx'
};
const extraDest=[...new Set(Object.values(extraMap))];
const extraResult=buildModules('src/FinanceExtras.tsx',extraDest,extraMap);
assertAcyclic(extraResult.graph,'FinanceExtras.tsx');writeOutputs(extraResult.outputs);
write('src/features/extras/index.ts',"export { RecurringTransactionsPage } from './recurring';\nexport { FinancialCalendarPage } from './calendar';\nexport { MonthComparisonPage } from './comparison';\nexport { TransactionTemplatesPage } from './templates';\n");

const opMap={
 SharedDebtInput:'src/lib/operations/transactions.ts',normalizeSharedDebtInputs:'src/lib/operations/transactions.ts',
 validateSharedDebtInputs:'src/lib/operations/transactions.ts',saveTransaction:'src/lib/operations/transactions.ts',
 recurringDateAtIndex:'src/lib/operations/transactions.ts',firstRecurringIndex:'src/lib/operations/transactions.ts',
 saveRecurringTransaction:'src/lib/operations/transactions.ts',syncRecurringTransactions:'src/lib/operations/transactions.ts',
 deleteRecurringTransaction:'src/lib/operations/transactions.ts',saveTransactionTemplate:'src/lib/operations/transactions.ts',
 deleteTransactionTemplate:'src/lib/operations/transactions.ts',deleteTransaction:'src/lib/operations/transactions.ts',
 saveAccount:'src/lib/operations/accounts.ts',deleteAccount:'src/lib/operations/accounts.ts',
 saveCard:'src/lib/operations/cards.ts',createCardPurchase:'src/lib/operations/cards.ts',updateCardPurchase:'src/lib/operations/cards.ts',
 payInvoice:'src/lib/operations/cards.ts',deleteCard:'src/lib/operations/cards.ts',deleteInvoicePayment:'src/lib/operations/cards.ts',
 importPurchasesFromJson:'src/lib/operations/imports.ts',parseRateFile:'src/lib/operations/imports.ts',
 createTransfer:'src/lib/operations/transfers.ts',deleteTransfer:'src/lib/operations/transfers.ts',
 createDebtor:'src/lib/operations/debtors.ts',updateDebtor:'src/lib/operations/debtors.ts',
 receiveDebtorPayment:'src/lib/operations/debtors.ts',deleteDebtorPayment:'src/lib/operations/debtors.ts',
 saveReserve:'src/lib/operations/reserves.ts',reserveMovementDelta:'src/lib/operations/reserves.ts',
 processReserveYields:'src/lib/operations/reserves.ts',saveReserveClosing:'src/lib/operations/reserves.ts',
 moveReserve:'src/lib/operations/reserves.ts',deleteReserve:'src/lib/operations/reserves.ts',deleteReserveMovement:'src/lib/operations/reserves.ts',
 createInvestment:'src/lib/operations/investments.ts',moveInvestment:'src/lib/operations/investments.ts',
 importCdiRates:'src/lib/operations/investments.ts',processCdiAccruals:'src/lib/operations/investments.ts',
 exportBackup:'src/lib/operations/backup.ts',restoreBackup:'src/lib/operations/backup.ts',
 encryptBackup:'src/lib/operations/backup.ts',decryptBackup:'src/lib/operations/backup.ts',toBase64:'src/lib/operations/backup.ts',fromBase64:'src/lib/operations/backup.ts',
 deleteDebtor:'src/lib/operations/linkedDeletes.ts',deletePurchase:'src/lib/operations/linkedDeletes.ts',
 deleteCategory:'src/lib/operations/categories.ts',
 WISHLIST_INITIAL_KEY:'src/lib/operations/wishlist.ts',saveWishlistInitialBalance:'src/lib/operations/wishlist.ts',
 createWishlistPurchase:'src/lib/operations/wishlist.ts',deleteWishlistPurchase:'src/lib/operations/wishlist.ts',
 clearTestData:'src/lib/operations/testData.ts'
};
const opDest=[...new Set(Object.values(opMap))];
const opResult=buildModules('src/lib/operations.ts',opDest,opMap);
assertAcyclic(opResult.graph,'lib/operations.ts');writeOutputs(opResult.outputs);
for(const file of opDest){
 const current=read(file);
 const fixed=current.replaceAll("'../types'","'../../types'").replaceAll('"../types"','"../../types"');
 if(fixed!==current)write(file,fixed);
 if(read(file).split('\n').some(line=>line.includes("from '../types'")||line.includes('from "../types"')))throw new Error("Import de types não normalizado em "+file);
}

write('src/lib/operations/index.ts',opDest.map(f=>"export * from './"+path.posix.basename(f,'.ts')+"';").join('\n')+'\n');
const linked=read('src/lib/operations/linkedDeletes.ts');
if(!linked.includes('deleteDebtor')||!linked.includes('deletePurchase'))throw new Error('Exclusões vinculadas não foram unificadas.');
write('src/main.tsx',read('src/main.tsx')
 .replace("import App from './App';","import App from './app/App';")
 .replace("import './styles.css';","import './styles/tokens.css';\nimport './styles/legacy.css';\nimport './styles/theme.css';"));

const css=postcss.parse(read('src/styles.css'),{from:'src/styles.css'});
const fontMap=new Map([['7px','11px'],['8px','11px'],['9px','12px'],['10px','12px'],['11px','13px'],['12px','13px'],['13px','14px']]);
let fonts=0,palette=0;
css.walkDecls(d=>{
 const old=d.value;
 d.value=d.value.replace(/#15966b/ig,'#0f7a4f').replace(/#d44d77/ig,'#b4234f');
 if(old!==d.value)palette++;
 if(d.prop.toLowerCase()==='font-size'){
  const v=d.value.trim().toLowerCase();if(fontMap.has(v)){d.value=fontMap.get(v);fonts++;}
 }else if(d.prop.toLowerCase()==='font'){
  const v=d.value.replace(/(^|\s)(7|8|9|10|11|12|13)px(?=\/|\s)/g,(m,p,n)=>p+fontMap.get(n+'px'));
  if(v!==d.value){d.value=v;fonts++;}
 }
});
function hexRgb(v){const m=v.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);if(!m)return null;const h=m[1].length===3?m[1].split('').map(x=>x+x).join(''):m[1];return[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));}
function lum(rgb){const c=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
function contrastWhite(rgb){return 1.05/(lum(rgb)+.05);}
function darken(rgb){if(contrastWhite(rgb)>=4.5)return rgb;let lo=0,hi=1;for(let i=0;i<24;i++){const mid=(lo+hi)/2;const c=rgb.map(v=>Math.round(v*mid));if(contrastWhite(c)>=4.5)lo=mid;else hi=mid;}return rgb.map(v=>Math.round(v*lo));}
function toHex(rgb){return '#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');}
const protectedSelectors=['.brand-mark','.btn-primary','.sidebar','.nav-item.active','.credit-card-visual','.top-avatar','.modal-backdrop','.profile-avatar','.status-pill'];
let darkened=0;
css.walkRules(rule=>{
 if(!rule.selector||protectedSelectors.some(x=>rule.selector.includes(x)))return;
 rule.walkDecls('color',d=>{
  const rgb=hexRgb(d.value);if(!rgb)return;
  const brightness=(Math.max(...rgb)+Math.min(...rgb))/510;
  if(brightness>.93||contrastWhite(rgb)>=4.5)return;
  d.value=toHex(darken(rgb));darkened++;
 });
});
write('src/styles/legacy.css','@layer legacy {\n'+css.toString()+'\n}\n');
write('src/styles/tokens.css',[
 '@layer tokens, legacy, theme;','@layer tokens {',
 ' :root { color-scheme:light; --purple:#5b21b6; --purple-2:#7c3aed; --purple-3:#a78bfa; --lavender:#f1ebff; --border:#e7e2ee; --muted:#625b6f; --text:#2b2436; --green:#0f7a4f; --red:#b4234f; --shadow:0 10px 30px rgba(42,27,70,.08);',
 ' --font-body:"DM Sans",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;',
 ' --radius-sm:8px; --radius-md:12px; --radius-lg:18px; --radius-xl:22px;',
 ' --shadow-soft:0 3px 12px rgba(42,27,70,.05); --shadow-card:0 8px 24px rgba(42,27,70,.07); --shadow-modal:0 24px 72px rgba(24,16,39,.28);',
 ' }','}',''
].join('\n'));
write('src/styles/theme.css',[
 '@layer theme {',
 ' :root { --text:#292435; --muted:#625d6c; --border:#e7e3ed; --surface:#fff; --surface-soft:#faf9fc; }',
 ' body { font-family:var(--font-body); color:var(--text); background:#f7f6fa; } .app-shell,.main-area { background:#f7f6fa; }',
 ' .sidebar { background:linear-gradient(180deg,#211a32 0%,#1d172c 100%); color:#f7f3ff; border-right:1px solid #302744; box-shadow:8px 0 28px rgba(20,14,34,.10); }',
 ' .brand-lockup strong { color:#fff; } .brand-lockup span,.version-label,.nav-group-title { color:#c5bdd2; }',
 ' .profile-card { background:rgba(255,255,255,.06); border-color:rgba(255,255,255,.12); } .profile-card strong,.profile-card span { color:#f0eaf8; } .profile-avatar { background:#51406e; color:#fff; }',
 ' .nav-item { color:#e2dbea; } .nav-item svg { color:#c8bdd8; } .nav-item:hover { color:#fff; background:rgba(255,255,255,.10); }',
 ' .nav-item.active { color:#fff; background:rgba(139,92,246,.28); box-shadow:inset 0 0 0 1px rgba(196,181,253,.22); } .nav-item.active svg { color:#e9ddff; }',
 ' .offline-pill { color:#ebe5f2; background:rgba(255,255,255,.06); border-color:rgba(255,255,255,.10); }',
 ' .topbar { background:rgba(255,255,255,.94); border-bottom-color:#e8e4ed; box-shadow:0 3px 14px rgba(42,27,70,.035); } .breadcrumb { color:#5b5366; } .breadcrumb span { color:var(--purple); }',
 ' .topbar h1,.page-heading h2,.welcome-row h2 { color:#292435; } .btn { min-height:40px; border-radius:var(--radius-md); font-weight:700; }',
 ' .btn-primary { color:#fff; background:linear-gradient(135deg,#7c3aed,#5b21b6); border-color:#5b21b6; box-shadow:0 5px 14px rgba(91,33,182,.20); }',
 ' .btn-secondary { color:#51229a; background:#f1ebff; border-color:#e2d7f8; } .btn-danger { color:#9f1239; background:#fff1f4; border-color:#f5d6e0; }',
 ' .stat-card,.panel,.bank-account-card,.reserve-card,.invoice-card { background:var(--surface); border:1px solid var(--border); border-radius:var(--radius-lg); box-shadow:var(--shadow-soft); } .stat-card:hover,.panel:hover { box-shadow:var(--shadow-card); }',
 ' .stat-info strong,.movement-total strong,.bank-balance b,.invoice-total strong,.reserve-amount strong,.comparison-metric>strong { font-variant-numeric:tabular-nums; }',
 ' .form-field input,.form-field select,.form-field textarea,.search-box,.filter-selects select,.filter-toolbar>select { border-color:#d8d2e0; border-radius:var(--radius-md); background:#fff; color:#292435; }',
 ' .form-field input:focus,.form-field select:focus,.form-field textarea:focus,button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible { outline:3px solid rgba(124,58,237,.34); outline-offset:2px; }',
 ' .table-scroll { border:1px solid #e9e5ee; border-radius:var(--radius-md); } thead th { background:#f4f1f8; color:#514a5d; } tbody td { border-bottom-color:#eeebf2; color:#4e4859; } tbody strong { color:#292435; }',
 ' .modal { border:1px solid #e6e1ec; border-radius:var(--radius-xl); box-shadow:var(--shadow-modal); } .modal-header { background:#fff; border-bottom-color:#eae6ef; } .modal-header h3 { color:#292435; }',
 ' .positive { color:#0f7a4f !important; } .negative { color:#b4234f !important; } .status-paid,.status-received { color:#0f7a4f; } .status-cancelled { color:#b4234f; }',
 ' @media(max-width:700px) { .icon-button,.btn,.nav-item,.month-selector button { min-height:44px; } .icon-button { min-width:44px; } .nav-item { padding-top:11px; padding-bottom:11px; } .form-field input,.form-field select,.form-field textarea { min-height:44px; } }',
 ' @media(max-width:390px) { .topbar { width:100%; min-width:0; padding-left:12px; padding-right:12px; } .topbar-left { min-width:0; flex:1 1 auto; overflow:hidden; gap:8px; } .topbar-left>div { min-width:0; } .topbar-left .breadcrumb,.header-clock { display:none; } .topbar-left h1 { max-width:100%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .topbar-actions { flex:0 0 auto; gap:2px; } .topbar-actions>.icon-button { width:44px; min-width:44px; } .topbar-actions .privacy-status,.topbar-actions .top-avatar { display:none; } }',
 ' @media(prefers-reduced-motion:reduce) { *,*::before,*::after { scroll-behavior:auto !important; animation-duration:.01ms !important; animation-iteration-count:1 !important; transition-duration:.01ms !important; } }',
 '}',''
].join('\n'));

write('.gitignore',['node_modules/','dist/','*.tsbuildinfo','.DS_Store','Thumbs.db','coverage/','playwright-report/','test-results/',''].join('\n'));
write('README.md',[
 '# Nexo Financeiro','',
 'Aplicação de finanças pessoais em React, TypeScript e Vite. Os dados ficam localmente no navegador, em IndexedDB com Dexie.','',
 '## Arquitetura','',
 '- src/app/: composição do aplicativo, navegação, relógio, estado global e histórico.',
 '- src/components/ui/: kit visual compartilhado, importado por components/ui.',
 '- src/components/forms/: formulários compartilhados entre funcionalidades.',
 '- src/components/charts/: paletas e elementos visuais de gráficos.',
 '- src/features/: páginas e fluxos por domínio; features/extras/ contém recorrências, calendário, comparativo e modelos.',
 '- src/lib/: persistência, cálculos, formatação, utilitários e operações. lib/operations/ é dividido por domínio e seu index.ts mantém compatibilidade com imports legados.',
 '- src/styles/: tokens, estilos legados em camada isolada e tema atual.',
 '',
 '## Regras de dependência','',
 '1. app/ compõe features/, components/ e lib/; páginas e componentes não importam o shell da aplicação.',
 '2. components/ui/, components/forms/ e components/charts/ não dependem de páginas ou regras específicas de uma feature.',
 '3. features/* consome componentes compartilhados e serviços de lib/. Evite dependências entre features; extraia código compartilhado para components/ ou lib/.',
 '4. Módulos de lib/operations/ importam dependências de forma direta e não importam pelo próprio index.ts. Exclusões com vínculos mútuos ficam em linkedDeletes.ts.',
 '5. lib/calculations.ts, db.ts, finance.ts, format.ts e types.ts são módulos centrais. Regras financeiras permanecem fora dos componentes visuais.',
 '6. As camadas CSS seguem a ordem tokens, legacy, theme. Novos estilos devem preferir tokens e a camada theme.',
 '',
 '## Dados e regras financeiras','',
 'A persistência e os cálculos financeiros são centralizados em src/lib/. Componentes não devem duplicar regras de movimentações, contas, cartões, dívidas, caixinhas ou backups. Devedores e Lista de desejos são ativados localmente pelo código XOTA; esse código controla a interface, não é um mecanismo de segurança.',
 '',
 '## Desenvolvimento e validação','',
 'npm install','npm run dev','npm run typecheck','npm test','npm run build','',
 'O deploy fica em .github/workflows/deploy.yml e executa testes, compilação e publicação no GitHub Pages.',''
].join('\n'));

write('.visual-check.mjs',[
 "import { spawn } from 'node:child_process';",
 "import { setTimeout as delay } from 'node:timers/promises';",
 "import { chromium } from 'playwright';",
 "import fs from 'node:fs';",
 "const server=spawn('npm',['run','preview','--','--host','127.0.0.1'],{stdio:'inherit'});",
 "const browser=await chromium.launch({headless:true});",
 "try{let ready=false;for(let i=0;i<40;i++){try{const r=await fetch('http://127.0.0.1:4173/nexo-financeiro/');if(r.ok){ready=true;break;}}catch{}await delay(500);}if(!ready)throw new Error('Vite preview não iniciou.');",
 "fs.mkdirSync('refactor-screenshots',{recursive:true});",
 "for(const v of [{width:1280,height:900,name:'desktop-1280'},{width:390,height:844,name:'mobile-390'}]){",
 "const context=await browser.newContext({viewport:{width:v.width,height:v.height},serviceWorkers:'block',deviceScaleFactor:1});const page=await context.newPage();",
 "await page.goto('http://127.0.0.1:4173/nexo-financeiro/',{waitUntil:'networkidle'});await page.waitForSelector('.app-shell');await page.waitForTimeout(700);",
 "const m=await page.evaluate(()=>{const overflow=[...document.querySelectorAll('body *')].map(el=>{const r=el.getBoundingClientRect();const st=getComputedStyle(el);return{tag:el.tagName,cls:typeof el.className==='string'?el.className:'',id:el.id,left:Math.round(r.left),right:Math.round(r.right),width:Math.round(r.width),scrollWidth:el.scrollWidth,overflowX:st.overflowX,text:(el.textContent||'').trim().slice(0,80)};}).filter(x=>x.width>0&&(x.left< -1||x.right>innerWidth+1)).sort((a,b)=>b.right-a.right).slice(0,30);return{viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,appReady:Boolean(document.querySelector('.app-shell .page-content')),overflow};});console.log(JSON.stringify({name:v.name,...m}));",
 "await page.screenshot({path:'refactor-screenshots/'+v.name+'.png',fullPage:true});",
 "if(!m.appReady||m.documentWidth>m.viewport||m.bodyWidth>m.viewport)throw new Error('Estouro horizontal em '+v.name+': '+JSON.stringify(m.overflow));",
 "await context.close();}",
 "}finally{await browser.close();server.kill('SIGTERM');}",
].join('\n'));

const diagnostics=ts.getPreEmitDiagnostics(program).map(d=>({code:d.code,message:ts.flattenDiagnosticMessageText(d.messageText,'\n')}));
console.log('DIAGNOSTICOS_TSC_ANTES='+JSON.stringify(diagnostics));
console.log('DECLARACOES_APP='+appResult.records.length);
console.log('DECLARACOES_EXTRAS='+extraResult.records.length);
console.log('DECLARACOES_OPERATIONS='+opResult.records.length);
console.log('ARQUIVOS_OPERATIONS='+opDest.length);
console.log('FONTES_ATUALIZADAS='+fonts);
console.log('CORES_TEXTO_ESCURECIDAS='+darkened);
console.log('DECLARACOES_PALETA_ATUALIZADAS='+palette);
remove('src/App.tsx');remove('src/FinanceExtras.tsx');remove('src/lib/operations.ts');remove('src/styles.css');remove('deploy.yml');
