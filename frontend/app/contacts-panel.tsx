'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { WorkspaceDialog } from './workspace-dialog';
import { requestJson } from './api-client';
import type { Contact, SessionUser } from './types';

const typeLabels = { customer: 'Клиент', supplier: 'Поставщик', both: 'Клиент и поставщик' };
const money = (value: number | null) => value === null ? 'Скрыто' : `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;

export function ContactsPanel({ user, initialQuery = '' }: { user: SessionUser; initialQuery?:string }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [togglingContactId, setTogglingContactId] = useState('');
  const canCreate = user.role !== 'viewer';
  const canArchive = ['owner', 'admin', 'manager'].includes(user.role);

  async function load() {
    setLoading(true);
    try { const data = await requestJson('/api/contacts'); setContacts(data.contacts); setLoadedOnce(true); setError(''); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить контакты'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let cancelled = false;
    requestJson('/api/contacts').then((data) => { if (!cancelled) { setContacts(data.contacts); setLoadedOnce(true); setError(''); } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Не удалось загрузить контакты'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru');
    if (!normalized) return contacts;
    return contacts.filter((item) => [item.name, item.phone, item.email, item.taxId].some((value) => value?.toLocaleLowerCase('ru').includes(normalized)));
  }, [contacts, query]);

  async function toggle(contact: Contact) {
    if (togglingContactId) return;
    setTogglingContactId(contact.id); setError('');
    try { await requestJson(`/api/contacts/${contact.id}/toggle`, { method: 'POST', body: '{}' }); await load(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось изменить контакт'); }
    finally { setTogglingContactId(''); }
  }

  const active = contacts.filter((item) => !item.archived);
  const initialLoading = loading && !loadedOnce;
  const initialLoadFailed = !loading && !loadedOnce && Boolean(error);
  return <>
    <section className="page-heading"><div><p className="eyebrow">Клиенты и поставщики</p><h1>Клиенты</h1><p className="heading-copy">Единая карточка клиента и история связанных операций.</p></div>{canCreate && !initialLoading && !initialLoadFailed && !showForm && !editingContact && <button className="primary-button" onClick={() => { setShowForm(true); setEditingContact(null); }}>＋ Добавить контакт</button>}</section>
    {(showForm || editingContact) && <ContactForm key={editingContact?.id || 'new'} contact={editingContact} onSaved={async () => { setShowForm(false); setEditingContact(null); await load(); }} onCancel={() => { setShowForm(false); setEditingContact(null); }} />}
    {error && !initialLoadFailed && <div className="context-banner error-banner"><span>!</span><p><strong>{error}</strong></p></div>}
    {initialLoading ? <section className="panel loading-panel">Загружаем контакты…</section> : initialLoadFailed ? <section className="panel access-denied"><span>!</span><div><h2>Контакты не загрузились</h2><p>Проверьте соединение с сервером и повторите запрос.</p><button className="secondary-button" onClick={load}>Повторить</button></div></section> : <><section className="module-summary contacts-summary"><article><span>Активных контактов</span><strong>{active.length}</strong><small>в базе</small></article><article><span>Клиентов</span><strong>{active.filter((item) => item.type !== 'supplier').length}</strong><small>покупатели</small></article><article><span>Поставщиков</span><strong>{active.filter((item) => item.type !== 'customer').length}</strong><small>закупки</small></article><article><span>Операций связано</span><strong>{active.reduce((sum, item) => sum + item.operationCount, 0)}</strong><small>история отношений</small></article></section>
    <section className="panel contacts-panel"><div className="panel-heading module-heading"><div><p className="eyebrow">Клиенты и поставщики</p><h2>Клиенты и поставщики</h2></div><label className="module-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Имя, телефон, email, БИН" /></label></div><div className="contact-grid">{visible.map((contact) => <article className={`contact-card ${contact.archived ? 'archived-card' : ''}`} key={contact.id}><div className="contact-card-top"><span className="contact-avatar">{contact.name.slice(0, 2).toUpperCase()}</span><div><strong>{contact.name}</strong><small>{typeLabels[contact.type]}</small></div><span className={`stock-state ${contact.archived ? 'muted' : 'ready'}`}>{contact.archived ? 'Архив' : 'Активен'}</span></div><dl><div><dt>Телефон</dt><dd>{contact.phone || '—'}</dd></div><div><dt>Email</dt><dd>{contact.email || '—'}</dd></div><div><dt>БИН / ИИН</dt><dd>{contact.taxId || '—'}</dd></div><div><dt>Операций</dt><dd>{contact.operationCount}</dd></div><div><dt>Оборот</dt><dd>{money(contact.turnover)}</dd></div></dl>{contact.note && <p>{contact.note}</p>}<div className="contact-card-actions">{!showForm && !editingContact && canCreate && <button className="row-action" onClick={() => { setEditingContact(contact); setShowForm(false); }}>Изменить</button>}{!showForm && !editingContact && canArchive && <button className="row-action" disabled={Boolean(togglingContactId)} onClick={() => toggle(contact)}>{togglingContactId === contact.id ? 'Сохраняем…' : contact.archived ? 'Вернуть из архива' : 'Переместить в архив'}</button>}</div></article>)}</div>{!loading && !error && visible.length === 0 && <div className="empty-state"><strong>{query.trim() ? 'Ничего не найдено' : 'Контактов пока нет'}</strong><span>{query.trim() ? 'Измените запрос или очистите строку поиска.' : 'Добавьте первого клиента или поставщика.'}</span></div>}</section></>}
  </>;
}

function ContactForm({ contact, onSaved, onCancel }: { contact: Contact | null; onSaved: () => Promise<void>; onCancel: () => void }) {
  const [form, setForm] = useState({ type: contact?.type || 'customer', name: contact?.name || '', phone: contact?.phone || '', email: contact?.email || '', taxId: contact?.taxId || '', note: contact?.note || '' });
  const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  function field(name: keyof typeof form, value: string) { setForm((current) => ({ ...current, [name]: value })); }
  async function submit(event: FormEvent) { event.preventDefault(); setSaving(true); setError(''); try { await requestJson(contact ? `/api/contacts/${contact.id}` : '/api/contacts', { method: contact ? 'PATCH' : 'POST', body: JSON.stringify(form) }); await onSaved(); } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось сохранить контакт'); } finally { setSaving(false); } }
  return <WorkspaceDialog title={contact ? 'Изменить контакт' : 'Добавить контакт'} context="Контакты" busy={saving} onClose={onCancel}><form className="entity-form contact-form" onSubmit={submit}><label><span>Тип</span><select value={form.type} onChange={(event) => field('type', event.target.value)}><option value="customer">Клиент</option><option value="supplier">Поставщик</option><option value="both">Клиент и поставщик</option></select></label><label className="wide"><span>Имя / организация</span><input value={form.name} onChange={(event) => field('name', event.target.value)} required /></label><label><span>Телефон</span><input value={form.phone} onChange={(event) => field('phone', event.target.value)} /></label><label><span>Email</span><input type="email" value={form.email} onChange={(event) => field('email', event.target.value)} /></label><label><span>БИН / ИИН</span><input value={form.taxId} onChange={(event) => field('taxId', event.target.value)} /></label><label className="wide"><span>Комментарий</span><input value={form.note} onChange={(event) => field('note', event.target.value)} /></label><span className="entity-form-actions"><button type="button" className="secondary-button" data-dialog-dismiss onClick={onCancel} disabled={saving}>Отмена</button><button className="primary-button" disabled={saving}>{saving ? 'Сохраняем…' : contact ? 'Сохранить' : 'Создать контакт'}</button></span></form>{error && <div className="form-error">{error}</div>}</WorkspaceDialog>;
}
