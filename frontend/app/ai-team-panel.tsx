'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requestJson } from './api-client';
import './ai-team.css';

type Agent = { slug: string; name: string; role: string; description?: string | null; status: string };
type Task = {
  id: string; number: string | number; prompt: string; status: string; agentSlug: string;
  report?: string | null; reportAgentSlug?: string | null; reviewStatus?: string | null; createdAt: string;
  siteChange?: boolean; error?: string | null;
  releaseReview?: { revision: string; approvedAt?: string | null; diff?: string };
};
type Message = { id: string; taskId?: string | null; fromSlug: string; toSlug?: string | null; kind: string; text: string; createdAt: string };
type Workspace = { agents: Agent[]; tasks: Task[]; messages: Message[]; selectedTask?: Task | null };
type Snapshot = { query: string; agent: string; data: Workspace };
type Decision = 'accepted' | 'rework';

const team = 'chief';
const taskPageSize = 6;
const pollIntervalMs = 2_500;
const timeFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Qyzylorda' });
const taskState: Record<string, { label: string; tone?: string }> = {
  queued: { label: 'В очереди' },
  running: { label: 'В работе', tone: 'active' },
  waiting: { label: 'Ждёт ответа', tone: 'active' },
  completed: { label: 'На проверке', tone: 'active' },
  failed: { label: 'Не выполнена', tone: 'error' },
  cancelled: { label: 'Отменена' },
};

function statusFor(task: Task) {
  if (task.releaseReview?.approvedAt) return { label: 'Одобрена для ручной выкладки', tone: 'active' };
  if (task.releaseReview && !task.reviewStatus) return { label: 'Ждёт решения владельца', tone: 'active' };
  if (task.reviewStatus === 'accepted') return { label: 'Принята', tone: 'success' };
  if (task.reviewStatus === 'rework') return { label: 'На доработке', tone: 'active' };
  if (task.siteChange && task.status === 'completed') return { label: 'Готово', tone: 'success' };
  return taskState[task.status] || { label: 'Ожидает' };
}

function taskTitle(prompt: string, max = 180) {
  const line = prompt.trim().split(/\r?\n/, 1)[0];
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function displayTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timeFormat.format(date) : '';
}

function nameFor(slug: string, agents: Agent[]) {
  if (slug === 'owner') return 'Вы';
  return agents.find(agent => agent.slug === slug)?.name || (slug === team ? 'Алия' : 'Агент');
}

function Avatar({ slug, name }: { slug: string; name: string }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('ru');
  return <span className="ai-team-avatar" data-agent={slug} aria-hidden="true">{initials || '·'}</span>;
}

function Feed({
  messages, agents, taskId, onOpenTask, title, emptyText, query,
}: {
  messages: Message[]; agents: Agent[]; taskId: string | null; onOpenTask: (id: string, report: boolean) => void;
  title: string; emptyText: string; query: string;
}) {
  const feed = useRef<HTMLDivElement>(null);
  const scrollWithMessages = useRef(true);
  const lastMessage = messages.at(-1)?.id;

  useEffect(() => {
    scrollWithMessages.current = true;
  }, [query]);

  useEffect(() => {
    const element = feed.current;
    if (element && scrollWithMessages.current) element.scrollTop = element.scrollHeight;
  }, [lastMessage, query]);

  return (
    <div ref={feed} className="ai-team-feed" role="log" aria-label={title} onScroll={(event) => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
      scrollWithMessages.current = scrollHeight - scrollTop - clientHeight < 64;
    }}>
      {messages.length ? <ol className="ai-team-thread">
        {messages.map(message => {
          const from = nameFor(message.fromSlug, agents);
          const reference = message.taskId;
          const isReport = message.kind === 'report';
          const opensTask = message.kind === 'receipt' ? reference !== taskId : !taskId && (isReport || message.kind === 'assignment');
          return <li key={message.id}>
            <Avatar slug={message.fromSlug} name={from} />
            <div className="ai-team-message">
              <div className="ai-team-message-head">
                <strong>{from}</strong>
                {message.toSlug && message.toSlug !== message.fromSlug && <span>→ {nameFor(message.toSlug, agents)}</span>}
                {displayTime(message.createdAt) && <time dateTime={message.createdAt}>{displayTime(message.createdAt)}</time>}
              </div>
              <p className="ai-team-message-body">{message.text}</p>
              {reference && opensTask && (
                <button type="button" className="ai-team-event-task" onClick={() => onOpenTask(reference, isReport)}>{isReport ? 'Открыть отчёт' : 'Открыть задачу'} <span aria-hidden="true">↗</span></button>
              )}
            </div>
          </li>;
        })}
      </ol> : <p className="ai-team-empty">{emptyText}</p>}
    </div>
  );
}

export function AiTeamPanel() {
  const [agent, setAgent] = useState(team);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState<{ query: string; text: string; error: boolean } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reviewText, setReviewText] = useState('');
  const [editingReview, setEditingReview] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletionNotice, setDeletionNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const pending = useRef(false);
  const pollController = useRef<AbortController | null>(null);
  const retry = useRef<{ signature: string; id: string } | null>(null);
  const params = new URLSearchParams({ agent });
  if (selectedTaskId) params.set('task', selectedTaskId);
  const query = params.toString();

  useEffect(() => {
    const controller = new AbortController();
    pollController.current = controller;
    let next: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        if (!document.hidden) {
          const data = await requestJson<Workspace>(`/api/ai-team?${query}`, { signal: controller.signal });
          if (!controller.signal.aborted) {
            setSnapshot({ query, agent, data });
            setLoadError('');
          }
        }
      } catch (caught) {
        if (!controller.signal.aborted) setLoadError(caught instanceof Error ? caught.message : 'Не удалось загрузить команду.');
      } finally {
        if (!controller.signal.aborted) next = setTimeout(poll, pollIntervalMs);
      }
    }
    void poll();
    return () => {
      controller.abort();
      if (next) clearTimeout(next);
    };
  }, [agent, query, refresh]);

  const ready = snapshot?.query === query ? snapshot.data : null;
  const agents = snapshot?.data.agents || [];
  const tasks = snapshot?.agent === agent ? snapshot.data.tasks : [];
  const visibleTasks = showAllTasks ? tasks : tasks.slice(0, taskPageSize);
  const selected = ready ? ready.selectedTask : tasks.find(task => task.id === selectedTaskId);
  const selectedAgent = agents.find(item => item.slug === agent);
  const draft = drafts[query] || '';
  const tasksStatus = selected ? statusFor(selected) : null;
  const messageFeedback = feedback?.query === query ? feedback : null;
  const busy = mutating || deleting;

  function selectAgent(slug: string) {
    setDeletionNotice(null);
    setAgent(slug);
    setSelectedTaskId(null);
    setShowReport(false);
    setShowAllTasks(false);
    setEditingReview(false);
    setReviewText('');
  }

  function openTask(id: string, report = false) {
    setDeletionNotice(null);
    setSelectedTaskId(id);
    setShowReport(report);
    setEditingReview(false);
    setReviewText('');
  }

  async function mutate(url: string, body: Record<string, string>, onSuccess: (result: { taskId?: string }) => void) {
    if (pending.current) return;
    pending.current = true;
    setMutating(true);
    setFeedback(null);
    const signature = JSON.stringify({ url, ...body });
    const requestId = retry.current?.signature === signature ? retry.current.id : crypto.randomUUID();
    retry.current = { signature, id: requestId };
    try {
      const result = await requestJson<{ taskId?: string }>(url, {
        method: 'POST',
        body: JSON.stringify({ ...body, requestId }),
      });
      retry.current = null;
      onSuccess(result);
      setRefresh(value => value + 1);
    } catch (caught) {
      setFeedback({ query, text: caught instanceof Error ? caught.message : 'Не удалось отправить запрос.', error: true });
    } finally {
      pending.current = false;
      setMutating(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!ready || !text) return;
    void mutate('/api/ai-team/messages', {
      agentSlug: agent, text, mode: 'chat',
      ...(selectedTaskId ? { taskId: selectedTaskId } : {}),
    }, () => setDrafts(values => ({ ...values, [query]: '' })));
  }

  function review(decision: Decision) {
    if (!selected) return;
    const text = reviewText.trim();
    const revision = decision === 'accepted' ? selected.releaseReview?.revision : undefined;
    void mutate(`/api/ai-team/tasks/${encodeURIComponent(selected.id)}/review`, { decision, ...(text ? { text } : {}), ...(revision ? { revision } : {}) }, () => {
      setEditingReview(false);
      setReviewText('');
      setFeedback({ query, text: revision ? 'Версия одобрена для отдельной ручной выкладки.' : decision === 'accepted' ? 'Отчёт принят.' : 'Задача возвращена на доработку.', error: false });
    });
  }

  async function deleteTask(task: Task) {
    if (pending.current || !window.confirm(`Удалить задачу №${task.number}? Из раздела «Команда ИИ» также исчезнут связанные задачи, переписка и отчёты.`)) return;
    pending.current = true;
    setDeleting(true);
    setDeletionNotice(null);
    try {
      const result = await requestJson<{ deleted: boolean; taskIds?: string[] }>(`/api/ai-team/tasks/${encodeURIComponent(task.id)}`, {
        method: 'DELETE',
        mode: 'same-origin',
      });
      if (result.deleted !== true) throw new Error('Сервер не подтвердил удаление.');
      const removed = new Set([task.id, ...(result.taskIds || [])]);
      // A poll started before deletion can still contain the removed conversation.
      pollController.current?.abort();
      setSelectedTaskId(current => current && removed.has(current) ? null : current);
      setSnapshot(current => current && {
        ...current,
        data: {
          ...current.data,
          tasks: current.data.tasks.filter(item => !removed.has(item.id)),
          messages: current.data.messages.filter(message => !message.taskId || !removed.has(message.taskId)),
          selectedTask: current.data.selectedTask && removed.has(current.data.selectedTask.id) ? null : current.data.selectedTask,
        },
      });
      setDeletionNotice({ text: `Задача №${task.number} удалена.`, error: false });
      setRefresh(value => value + 1);
    } catch (caught) {
      const reason = caught instanceof Error ? ` ${caught.message}` : '';
      setDeletionNotice({ text: `Не удалось удалить задачу №${task.number}.${reason}`, error: true });
    } finally {
      pending.current = false;
      setDeleting(false);
    }
  }

  return <section className="ai-team-page" aria-labelledby="ai-team-title">
    <header className="ai-team-heading">
      <h1 id="ai-team-title">Команда ИИ</h1>
      {loadError && <div className="ai-team-error"><p role="alert">{loadError}</p><button className="secondary-button" type="button" onClick={() => setRefresh(value => value + 1)}>Повторить</button></div>}
    </header>
    <div className="ai-team-frame">
      <aside className="ai-team-roster" aria-label="Команда и задачи">
        <h2>Сотрудники</h2>
        <button className="ai-team-person" type="button" aria-pressed={agent === team && !selectedTaskId} onClick={() => selectAgent(team)}>
          <Avatar slug={team} name="ИИ" />
          <span className="ai-team-person-copy"><strong>Вся команда</strong><small>{nameFor(team, agents)} · координатор</small></span>
        </button>
        {agents.filter(item => item.slug !== team).map(item => (
          <button key={item.slug} type="button" className="ai-team-person" aria-pressed={agent === item.slug && !selectedTaskId} onClick={() => selectAgent(item.slug)}>
            <Avatar slug={item.slug} name={item.name} />
            <span className="ai-team-person-copy"><strong>{item.name}</strong><small>{item.role}{item.status === 'archived' ? ' · архив' : ''}</small></span>
          </button>
        ))}
        <h2 className="ai-team-roster-tasks">Задачи</h2>
        {visibleTasks.length === 0 && <p className="ai-team-empty">{snapshot?.agent === agent ? 'Задач пока нет.' : 'Загружаем…'}</p>}
        {visibleTasks.map(task => (
          <button type="button" key={task.id} className="ai-team-task-link" aria-pressed={selectedTaskId === task.id} onClick={() => openTask(task.id)}>
            <span className="ai-team-task-id">#{task.number}</span>
            <span className="ai-team-task-copy"><strong>{taskTitle(task.prompt, 58)}</strong><small>{statusFor(task).label}</small></span>
          </button>
        ))}
        {tasks.length > taskPageSize && <button type="button" className="secondary-button" onClick={() => setShowAllTasks(value => !value)}>{showAllTasks ? 'Свернуть список' : 'Все задачи'}</button>}
      </aside>
      <div className="ai-team-main">
        <header className="ai-team-main-head">
          <div>
            {selected && <p className="ai-team-muted">Задача №{selected.number}{selected.siteChange && ' · Правка сайта'}</p>}
            <h2>{selected ? taskTitle(selected.prompt) : agent === team ? 'Переписка команды' : selectedAgent?.name || 'Переписка'}</h2>
            {!selected && selectedAgent?.description && <p className="ai-team-muted">{selectedAgent.description}</p>}
          </div>
          {selected && tasksStatus && <div className="ai-team-task-actions">
            <span className="ai-team-status" data-kind={tasksStatus.tone} role="status">{tasksStatus.label}</span>
            <button type="button" className="danger-button" disabled={busy} onClick={() => void deleteTask(selected)}>Удалить задачу</button>
          </div>}
        </header>
        {deletionNotice && <div className="ai-team-deletion-notice">
          <p role={deletionNotice.error ? 'alert' : 'status'} className={deletionNotice.error ? 'ai-team-error' : 'ai-team-feedback'}>{deletionNotice.text}</p>
        </div>}
        {selected && <nav className="ai-team-tabs" aria-label="Детали задачи">
          <button type="button" aria-pressed={!showReport} onClick={() => setShowReport(false)}>Переписка</button>
          <button type="button" aria-pressed={showReport} onClick={() => setShowReport(true)}>Отчёт</button>
        </nav>}
        {showReport && selected ? <section className="ai-team-report" aria-label="Отчёт по задаче">
          {selected.report
            ? <div className="ai-team-report-block"><h3>Отчёт · {nameFor(selected.reportAgentSlug || selected.agentSlug, agents)}</h3><p className="ai-team-report-text">{selected.report}</p></div>
            : <p className="ai-team-empty">{selected.error || 'Отчёт появится после выполнения задачи.'}</p>}
          {selected.releaseReview?.diff && <details className="ai-team-candidate">
            <summary>Посмотреть изменения · {selected.releaseReview.revision.slice(0, 12)}</summary>
            <pre>{selected.releaseReview.diff}</pre>
          </details>}
          {selected.report && selected.status === 'completed' && !selected.reviewStatus && (
            editingReview ? <form className="ai-team-rework" onSubmit={event => { event.preventDefault(); review('rework'); }}>
              <label><span className="ai-team-label">Что нужно доработать</span><textarea rows={2} maxLength={1_500} value={reviewText} onChange={event => setReviewText(event.target.value)} disabled={busy} /></label>
              <div className="ai-team-report-actions">
                <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditingReview(false)}>Отмена</button>
                <button type="submit" className="primary-button" disabled={busy}>Вернуть на доработку</button>
              </div>
            </form> : <div className="ai-team-report-actions">
              <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditingReview(true)}>Вернуть на доработку</button>
              <button type="button" className="primary-button" disabled={busy} onClick={() => review('accepted')}>{selected.releaseReview ? 'Одобрить для ручной выкладки' : 'Принять отчёт'}</button>
            </div>
          )}
          {messageFeedback && <p role={messageFeedback.error ? 'alert' : 'status'} className={messageFeedback.error ? 'ai-team-error' : 'ai-team-feedback'}>{messageFeedback.text}</p>}
        </section> : <>
          <Feed messages={ready?.messages || []} agents={agents} taskId={selectedTaskId} onOpenTask={openTask} query={query}
            title={selected ? `Переписка по задаче №${selected.number}` : 'Переписка'}
            emptyText={!ready ? loadError || 'Загружаем переписку…' : selectedTaskId && !selected ? 'Задача не найдена.' : 'Переписка пока пуста.'} />
          {selectedAgent?.status !== 'archived' && (!selectedTaskId || selected) && (
            <form className="ai-team-composer" onSubmit={send}>
              <label><span className="ai-team-label">{selected ? 'Сообщение по задаче' : agent === team ? 'Сообщение команде' : `Сообщение · ${selectedAgent?.name || 'агент'}`}</span>
                <textarea rows={2} maxLength={2_800} value={draft} disabled={busy || !ready}
                  onChange={event => {
                    const value = event.target.value;
                    setDrafts(values => ({ ...values, [query]: value }));
                  }}
                  onKeyDown={event => {
                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }} />
              </label>
              <div className="ai-team-composer-actions">
                <button type="submit" className="primary-button" disabled={busy || !ready || !draft.trim()}>{mutating ? 'Отправляем…' : 'Отправить'}</button>
              </div>
              {messageFeedback && <p role="alert" className="ai-team-error">{messageFeedback.text}</p>}
            </form>
          )}
        </>}
      </div>
    </div>
  </section>;
}
