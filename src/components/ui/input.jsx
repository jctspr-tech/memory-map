// Adapted manually from shadcn/ui new-york-v4. See SHADCN-SOURCE.md and LICENSE.
import { cn } from 'cn';

function Input({ className, type, ...props }) {
  return <input type={type} data-slot="input" className={cn(
    'block h-auto min-h-[43px] w-full min-w-0 rounded-md border border-solid border-input bg-background px-[10px] py-[9px] text-base text-foreground transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
    className,
  )} {...props} />;
}

export { Input };
