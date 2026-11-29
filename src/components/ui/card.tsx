import * as React from 'react';
import {cn} from '@/lib/utils';
/** Top-level panel (Command's `.panel`): solid surface, one hairline, no shadow, blur or gradient. */
export const Card=React.forwardRef<HTMLDivElement,React.HTMLAttributes<HTMLDivElement>>(({className,...props},ref)=><div ref={ref} className={cn('rounded-[22px] border border-line bg-surface p-5',className)} {...props}/>);Card.displayName='Card';
