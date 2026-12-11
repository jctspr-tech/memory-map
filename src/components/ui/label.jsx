// Adapted manually from shadcn/ui new-york-v4. See SHADCN-SOURCE.md and LICENSE.
import { cn } from 'cn';
import { Label as LabelPrimitive } from 'radix-ui';

function Label({ className, ...props }) {
  return <LabelPrimitive.Root data-slot="label" className={cn(
    'block text-sm leading-normal font-semibold select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50', className,
  )} {...props} />;
}

export { Label };
