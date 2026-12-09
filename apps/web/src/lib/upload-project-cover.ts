import { coverExtension } from './project-cover';
import { HttpError } from './validation';

export function uploadProjectCover(id: string, file: File, onProgress: (value: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const connectionError = () => reject(new Error('연결을 확인한 후 이미지 업로드를 다시 시도해 주세요.'));
    request.open('PUT', `/api/v1/projects/${id}/cover`);
    request.responseType = 'json';
    request.timeout = 45000;
    request.setRequestHeader('X-Image-Extension', coverExtension(file.name));
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    request.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    };
    request.upload.onload = () => onProgress(100);
    request.onload = () => {
      if (request.status === 200 && typeof request.response?.cover_path === 'string') resolve(request.response.cover_path);
      else reject(new HttpError(request.status, request.response?.error?.code ?? 'UPLOAD',
        request.response?.error?.message ?? '이미지를 저장하지 못했습니다.'));
    };
    request.onerror = connectionError;
    request.ontimeout = connectionError;
    request.onabort = connectionError;
    request.send(file);
  });
}
