export type Palette = {
  bg: string;
  text: string;
  muted: string;
  border: string;
  card: string;
  green: string;
  onGreen: string;
  danger: string;
};

export function palette(scheme: string | null | undefined): Palette {
  if (scheme === 'dark') {
    return {
      bg: '#1A1A1A',
      text: '#F5F5F5',
      muted: '#B7BDB4',
      border: '#2F322F',
      card: '#242624',
      green: '#7FB069',
      onGreen: '#1A1A1A',
      danger: '#F0A8A4',
    };
  }
  return {
    bg: '#F7F8F6',
    text: '#1A1A1A',
    muted: '#6B6F6B',
    border: '#E4E8E0',
    card: '#FFFFFF',
    green: '#4F7942',
    onGreen: '#FFFFFF',
    danger: '#C21F1F',
  };
}
