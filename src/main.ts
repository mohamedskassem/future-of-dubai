import 'mapbox-gl/dist/mapbox-gl.css';
import { cover } from './app';
import { play } from './map/mapbox';

const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
if (token) void play(token);
else cover('token');
