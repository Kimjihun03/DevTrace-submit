'use client';

import { useEffect, useId, useState, type DragEvent } from 'react';
import { coverAccept, coverExtension, coverSizeLabel, maxCoverBytes } from '@/lib/project-cover';
import { ProjectCover } from './project-cover';

export type CoverSelection = { file: File; url: string };

export function CoverPicker({ selection, onSelect, disabled, inlinePreview = false }: {
  selection?: CoverSelection; onSelect: (value?: CoverSelection) => void; disabled: boolean; inlinePreview?: boolean;
}) {
  const hint = useId();
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => { if (selection) URL.revokeObjectURL(selection.url); }, [selection]);

  function select(file?: File) {
    if (disabled || !file) return;
    if (!['jpg', 'jpeg', 'png', 'webp'].includes(coverExtension(file.name))) {
      setError('JPG, PNG, WebP 파일을 선택해 주세요.');
    } else if (!file.size || file.size > maxCoverBytes) {
      setError(`내용이 있는 ${coverSizeLabel} 이하의 이미지를 선택해 주세요.`);
    } else {
      setError('');
      onSelect({ file, url: URL.createObjectURL(file) });
    }
  }

  function drop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!disabled && event.dataTransfer.files.length > 1) setError('대표 이미지는 한 장만 선택할 수 있습니다.');
    else select(event.dataTransfer.files[0]);
  }

  const preview = selection && <ProjectCover src={selection.url} className="cover-preview"
    alt="선택한 대표 이미지 미리보기" label="기본 커버" />;
  const dropZone = <label className="cover-drop" data-dragging={dragging} onDragOver={event => {
      event.preventDefault();
      if (!disabled) setDragging(true);
    }} onDragLeave={() => setDragging(false)} onDrop={drop}>
      {inlinePreview ? <span><span className="cover-add" aria-hidden="true">＋</span>
        <strong>대표 이미지 등록</strong><small>이미지를 선택하거나 이곳에 끌어 놓으세요.</small></span>
        : '대표 이미지 선택 또는 파일 끌어 놓기'}
      <input type="file" accept={coverAccept} disabled={disabled} aria-describedby={hint}
        aria-label={inlinePreview ? '대표 이미지 선택' : undefined} onChange={event => {
        select(event.currentTarget.files?.[0]);
        event.currentTarget.value = '';
      }} />
    </label>;
  return <div className="cover-picker">
    {inlinePreview ? <div className="cover-picker-surface">{dropZone}{preview}</div> : dropZone}
    <small id={hint}>JPG, PNG, WebP · 최대 {coverSizeLabel} · 16:9, 1280×720 권장</small>
    {error && <p role="alert">{error}</p>}
    {selection && <>
      {!inlinePreview && preview}
      <div className="actions"><small>{selection.file.name}</small>
        <button type="button" disabled={disabled} onClick={() => { setError(''); onSelect(undefined); }}>{inlinePreview ? '이미지 제거' : '선택 취소'}</button>
      </div>
    </>}
  </div>;
}
