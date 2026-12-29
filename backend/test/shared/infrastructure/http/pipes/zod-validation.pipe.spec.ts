import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '@/shared/infrastructure/http/pipes/zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const schema = z.object({
    name: z.string().min(1, 'El nombre es requerido'),
    amount: z.number().positive('El monto debe ser positivo'),
    active: z.boolean().default(true),
  });

  let pipe: ZodValidationPipe<z.infer<typeof schema>>;

  beforeEach(() => {
    pipe = new ZodValidationPipe(schema);
  });

  it('returns parsed data including schema defaults on valid input', () => {
    const result = pipe.transform({ name: 'Banco', amount: 1500 });
    expect(result).toEqual({ name: 'Banco', amount: 1500, active: true });
  });

  it('throws BadRequestException with the first Zod issue message on validation error', () => {
    expect(() => pipe.transform({ name: '', amount: -10 })).toThrow(BadRequestException);
    expect(() => pipe.transform({ name: '', amount: -10 })).toThrow('El nombre es requerido');
  });

  it('falls back to default Spanish error message when issue message is empty', () => {
    const customSchema = z.object({
      value: z.string().refine(() => false, { message: '' }),
    });
    const customPipe = new ZodValidationPipe(customSchema);

    expect(() => customPipe.transform({ value: 'abc' })).toThrow(BadRequestException);
    expect(() => customPipe.transform({ value: 'abc' })).toThrow('Datos de entrada inválidos');
  });
});
