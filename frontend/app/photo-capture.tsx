'use client';
/* eslint-disable @next/next/no-img-element -- authenticated private media cannot use the public image optimizer */

import { ChangeEvent, useRef, useState } from 'react';
import { requestJson } from './api-client';
import { CloseIcon } from './close-icon';
import type { OperationDetailData } from './types';

type Photo = OperationDetailData['photos'][number];
type Item = OperationDetailData['items'][number];

async function cameraBlob(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('Выберите фотографию');
  if (file.size > 30_000_000) {
    throw new Error('Исходное фото больше 30 МБ. Выберите обычный режим камеры вместо 50/200 МП.');
  }
  let bitmap: ImageBitmap;
  try {
    // Ask Android's decoder for a reduced bitmap so a 50/200 MP photo is not fully held by the page.
    bitmap = await createImageBitmap(file, { resizeWidth: 1600, resizeQuality: 'high' });
  } catch {
    if (file.size > 15_000_000) {
      throw new Error('Фото слишком большое для обработки. Снимите его в обычном разрешении.');
    }
    bitmap = await createImageBitmap(file);
  }
  try {
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не удалось подготовить фотографию');
    context.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Не удалось сжать фотографию')),
      'image/jpeg', 0.82,
    ));
  } finally { bitmap.close(); }
}

export function PhotoCapture({ operationId, items, photos, canUpload, canDelete, onChanged }: {
  operationId: string;
  items: Item[];
  photos: Photo[];
  canUpload: boolean;
  canDelete: boolean;
  onChanged: () => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [itemId, setItemId] = useState(items[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    let uploaded = 0;
    setBusy(true); setError('');
    try {
      for (const file of files) {
        const blob = await cameraBlob(file);
        if (blob.size > 6_000_000) throw new Error('Фото после сжатия всё ещё больше 6 МБ');
        const query = new URLSearchParams({
          operationItemId: itemId,
          kind: 'receipt',
          name: file.name.replace(/\.[^.]+$/, '') + '.jpg',
        });
        const response = await fetch(`/api/operations/${operationId}/photos?${query}`, {
          method: 'POST', credentials: 'include', headers: { 'content-type': 'image/jpeg' }, body: blob,
        });
        const raw = await response.text();
        let payload: { error?: string } = {};
        try { payload = raw ? JSON.parse(raw) : {}; }
        catch { payload = { error: `Сервер не смог обработать фото (HTTP ${response.status})` }; }
        if (!response.ok) throw new Error(payload.error || 'Фото не загрузилось');
        uploaded += 1;
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить фото'); }
    finally {
      if (uploaded > 0) {
        try { await onChanged(); }
        catch { setError((current) => current || 'Фото загружено, но список не обновился. Откройте документ повторно.'); }
      }
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove(photo: Photo) {
    if (!window.confirm('Убрать это фото из документа?')) return;
    setBusy(true); setError('');
    try { await requestJson(`/api/photos/${photo.id}`, { method: 'DELETE', body: '{}' }); await onChanged(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось удалить фото'); }
    finally { setBusy(false); }
  }

  return <section className="receipt-photo-block">
    <div className="receipt-photo-head"><div><p className="eyebrow">RECEIPT EVIDENCE // PRIVATE</p><h3>Фото товара при поступлении</h3><small>Фото доступно только авторизованным сотрудникам и хранится вместе с резервной копией.</small></div>{canUpload && <label className={`primary-button photo-button ${busy ? 'disabled' : ''}`}>＋ Камера / галерея<input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple disabled={busy || !itemId} onChange={upload} /></label>}</div>
    {canUpload && items.length > 1 && <label className="photo-item-select"><span>К какой позиции прикрепить</span><select value={itemId} onChange={(event) => setItemId(event.target.value)}>{items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.productName}</option>)}</select></label>}
    {error && <div className="form-error">{error}</div>}
    {photos.length ? <div className="receipt-photo-grid">{photos.map((photo) => <figure key={photo.id}><a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={photo.originalName} /></a><figcaption><span>{items.find((item) => item.id === photo.operationItemId)?.productName || 'Документ'}</span><small>{photo.createdByName}</small></figcaption>{canDelete && <button type="button" disabled={busy} onClick={() => remove(photo)} aria-label="Удалить фото"><CloseIcon /></button>}</figure>)}</div> : <div className="drawer-empty">Фото ещё нет. При приёмке можно снять коробку, пломбу и наклейку с S/N.</div>}
  </section>;
}
