import type { KeyboardEvent } from 'react';

/** A filter inside an editor must never implicitly submit its parent form. */
export function preventSearchSubmit(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
}
