import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Minnie AI Assistant',
    short_name: 'Minnie',
    description: 'Realtime voice AI assistant for Windows, iOS, Android, and IoT devices',
    start_url: '/mobile',
    display: 'standalone',
    background_color: '#060b14',
    theme_color: '#060b14',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/minnie-avatar.jpg',
        sizes: '512x512',
        type: 'image/jpeg',
      },
    ],
  };
}
