import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays,
  CalendarRange, Check, ChevronLeft, ChevronRight, CreditCard, Download, Eye, EyeOff, FileBarChart,
  FileText, FolderOpen, Gauge, Goal, HandCoins, Landmark, Layers3, LayoutDashboard, Menu, Plus,
  Search, Settings, ShieldCheck, Smartphone, Target, TrendingDown, TrendingUp, Wallet, X, Upload, Pencil,
  PiggyBank, Receipt, CircleHelp, Trash2, Undo2, Redo2, ShoppingBag, Repeat2, GitCompareArrows, Copy,
} from 'lucide-react';
import { dateBR, daysInMonth, firstUsageMonth, fromCents, makeId, money, monthBR, today, toCents } from '../lib/format';
import {
  clearTestData, createCardPurchase, createDebtor, createTransfer, createWishlistPurchase, decryptBackup,
  deleteAccount, deleteCard, deleteCategory, deleteDebtor, deleteDebtorPayment, deleteInvoicePayment,
  deletePurchase, deleteReserve, deleteReserveMovement, deleteTransaction, deleteTransfer, deleteWishlistPurchase, encryptBackup, exportBackup, moveReserve, saveReserveClosing,
  payInvoice, processReserveYields, receiveDebtorPayment, restoreBackup, saveAccount, saveCard, saveReserve, saveTransaction, saveWishlistInitialBalance, importPurchasesFromJson, updateCardPurchase, updateDebtor, syncRecurringTransactions,
} from '../lib/operations';
import { PRIVATE_SECTIONS_ACCESS_CODE } from "../app/privateSections";
import type { CommonProps } from "../app/types";
import { Button, Field, PageHeading, Panel, PanelHeader } from "../components/ui";
import { downloadFile } from "../lib/download";
import { db } from "../lib/db";
import { MoneyInput } from "../components/ui";

export function SettingsPage({ act, privateSectionsUnlocked, onUnlockPrivateSections }: CommonProps & { privateSectionsUnlocked: boolean; onUnlockPrivateSections: (enabled: boolean) => void }) {
  const [message, setMessage] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [password, setPassword] = useState('');
  const [purchaseImportJson, setPurchaseImportJson] = useState('');
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState('');
  useEffect(() => { db.settings.get('lowBalanceAlertCents').then((setting) => { if (setting) setLowBalanceThreshold(fromCents(Number(setting.value) || 0)); }); }, []);
  const saveLowBalanceThreshold = () => act(async () => { const cents = toCents(lowBalanceThreshold || '0'); if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('Informe um limite válido.'); await db.settings.put({ key: 'lowBalanceAlertCents', value: cents }); }, 'Limite de alerta atualizado.');
  const exportFile = async (encrypted: boolean) => {
    try {
      const payload = await exportBackup();
      const result = encrypted ? await encryptBackup(payload, password) : payload;
      downloadFile(JSON.stringify(result, null, 2), `nexo-backup-${today()}${encrypted ? '-criptografado' : ''}.json`, 'application/json');
      setMessage(encrypted ? 'Backup criptografado exportado.' : 'Backup exportado. Guarde o arquivo em local seguro.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível exportar.'); }
  };
  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      let payload = parsed;
      if (parsed && typeof parsed === 'object' && (parsed as { format?: string }).format === 'NEXO-AES-GCM-1') payload = await decryptBackup(parsed as { format: string; salt: string; iv: string; data: string }, password);
      
      const ok = await act(() => restoreBackup(payload, false), 'Backup restaurado sem duplicar registros já existentes.');
      if (ok) setMessage('Backup restaurado sem duplicar registros já existentes.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Arquivo inválido ou senha incorreta.'); }
  };
  const submitAccessCode = () => {
    if (accessCode !== PRIVATE_SECTIONS_ACCESS_CODE) {
      setMessage('Código incorreto. Confira e tente novamente.');
      setAccessCode('');
      return;
    }
    onUnlockPrivateSections(true);
    setAccessCode('');
    setMessage('Áreas privadas desbloqueadas neste navegador.');
  };
  const importPurchasesJson = async () => {
    let payload: unknown;
    try { payload = JSON.parse(purchaseImportJson); }
    catch { setMessage('JSON inválido. Confira a sintaxe antes de importar.'); return; }
    let summary: Awaited<ReturnType<typeof importPurchasesFromJson>> | undefined;
    const ok = await act(async () => { summary = await importPurchasesFromJson(payload); }, 'Movimentações importadas com sucesso.');
    if (ok && summary) {
      const methods = Object.entries(summary.paymentModeCounts).map(([name, count]) => count + ' ' + name).join(', ');
      setMessage(summary.importedCount + ' registros importados, total de ' + money(summary.totalCents) + '. Formas de pagamento: ' + methods + '. ' + summary.debtorCount + ' valores a receber foram vinculados.');
      setPurchaseImportJson('');
    }
  };
  const loadPurchaseJsonFile = async (file?: File) => {
    if (!file) return;
    try {
      setPurchaseImportJson(await file.text());
      setMessage('JSON carregado. Confira o conteúdo e clique em Importar compras.');
    } catch { setMessage('Não foi possível ler o arquivo JSON.'); }
  };
  return <><PageHeading eyebrow="PRIVACIDADE E DADOS" title="Configurações e backup" description="Gerencie a segurança dos seus dados, exporte cópias e restaure o sistema."/>
    <Panel>
      {privateSectionsUnlocked
        ? <div className="settings-actions"><span className="status-pill status-received">Ativado</span><Button variant="secondary" onClick={() => { onUnlockPrivateSections(false); setMessage('Bloqueado.'); }}>Bloquear</Button></div>
        : <div className="settings-actions"><Field label="CODIGO"><input type="password" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submitAccessCode(); }} autoComplete="off" placeholder="CODIGO" maxLength={32}/></Field><Button onClick={submitAccessCode} disabled={!accessCode.trim()}>Ativar</Button></div>}
    </Panel>
    {privateSectionsUnlocked && <Panel className="json-import-panel">
      <div className="settings-icon purple"><Upload size={20}/></div>
      <h3>Importar movimentações por JSON</h3>
      <p>Importe várias compras e movimentações de uma só vez, usando Pix, dinheiro, cartão de débito, cartão de crédito, Reserva de planos ou outro meio. É possível misturar formas de pagamento no mesmo arquivo.</p>
      <Field label="Conteúdo JSON">
        <textarea className="json-import-textarea" rows={9} value={purchaseImportJson} onChange={(event) => setPurchaseImportJson(event.target.value)} placeholder={'Cole um JSON com "purchases" e informe em cada item: description, totalCents, purchaseDate e paymentMode. Para Pix/dinheiro/débito, informe também "account"; para crédito, "card" e opcionalmente "installmentsCount" e "firstDueMonth".'}/>
      </Field>
      <div className="settings-actions">
        <label className="btn btn-secondary file-button"><Upload size={15}/> Selecionar arquivo<input type="file" accept=".json,application/json" onChange={(event) => { void loadPurchaseJsonFile(event.target.files?.[0]); event.currentTarget.value = ''; }}/></label>
        <Button onClick={() => void importPurchasesJson()} disabled={!purchaseImportJson.trim()}>Importar movimentações</Button>
      </div>
      <small className="json-import-hint">Disponível somente enquanto as áreas privadas estiverem desbloqueadas com o código. A mesma importação não será duplicada.</small>
    </Panel>}
    <Panel className="low-balance-setting"><div className="settings-icon lavender"><Wallet size={20}/></div><h3>Alerta de saldo disponível</h3><p>O NEXO avisará na tela inicial quando o dinheiro livre nas contas ficar abaixo do limite escolhido. Use zero para desativar.</p><div className="settings-actions"><Field label="Limite mínimo (R$)"><MoneyInput value={lowBalanceThreshold} onChange={setLowBalanceThreshold}/></Field><Button onClick={() => void saveLowBalanceThreshold()}>Salvar limite</Button></div></Panel>
    <div className="settings-grid"><Panel><div className="settings-icon purple"><Download size={20}/></div><h3>Backup dos dados</h3><p>Exporte suas informações em JSON para guardar uma cópia completa das contas, movimentações, cartões, parcelas, devedores, reservas e CDI.</p><div className="settings-actions"><Button onClick={() => void exportFile(false)}><Download size={15}/> Exportar JSON</Button></div></Panel><Panel><div className="settings-icon green"><ShieldCheck size={20}/></div><h3>Backup criptografado</h3><p>Use uma senha para proteger o arquivo com AES-GCM e derivação de chave PBKDF2. A senha não é salva pelo Nexo.</p><Field label="Senha (mínimo 8 caracteres)"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Defina uma senha forte"/></Field><div className="settings-actions"><Button variant="secondary" onClick={() => void exportFile(true)} disabled={password.length < 8}>Exportar criptografado</Button></div></Panel><Panel><div className="settings-icon lavender"><Upload size={20}/></div><h3>Restaurar backup</h3><p>Importe um JSON exportado pelo Nexo. A restauração mescla registros e evita duplicatas por identificador.</p><Field label="Senha do backup criptografado (se aplicável)"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)}/></Field><label className="btn btn-secondary file-button"><Upload size={15}/> Selecionar arquivo<input type="file" accept=".json,application/json" onChange={(e) => void importFile(e.target.files?.[0])}/></label></Panel><Panel><div className="settings-icon pink"><Smartphone size={20}/></div><h3>Privacidade e armazenamento</h3><p>Seus dados ficam no IndexedDB deste navegador e não são enviados para um servidor. O armazenamento local não é automaticamente criptografado.</p><ul className="settings-list"><li>Não armazene senhas bancárias ou números completos de cartões.</li><li>Limpar os dados do navegador pode apagar suas informações.</li><li>Faça backups periódicos e guarde uma cópia fora do dispositivo.</li><li>O modo offline depende do primeiro carregamento completo da aplicação.</li></ul></Panel></div><Panel><div className="settings-icon pink"><Trash2 size={20}/></div><h3>Apagar dados de teste</h3><p>Remove os registros deste navegador e recria apenas os cadastros iniciais vazios. Faça um backup antes, caso queira conservar alguma informação.</p><div className="settings-actions"><Button variant="danger" onClick={() => { void act(() => clearTestData(), 'Os dados de teste foram apagados e os cadastros vazios foram recriados.'); }}>Apagar todos os dados</Button></div></Panel>{message && <div className="info-note"><Check size={17}/><span>{message}</span><button className="icon-button mini" onClick={() => setMessage('')}><X size={14}/></button></div>}<Panel className="about-panel"><PanelHeader title="Sobre o Nexo"/><div className="about-grid"><div><span>Versão</span><strong>1.0.0</strong></div><div><span>Banco de dados</span><strong>IndexedDB · Dexie.js</strong></div><div><span>Hospedagem</span><strong>GitHub Pages</strong></div><div><span>Arquitetura</span><strong>100% navegador</strong></div></div></Panel></>;
}
