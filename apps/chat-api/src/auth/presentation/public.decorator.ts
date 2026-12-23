import { SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../auth.constants.js';

/** Marks a controller or route handler as accessible without an active AURA session. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
