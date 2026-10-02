import { z } from 'zod';

export const customerSchema = z.object({
  name: z.string({ error: 'ต้องระบุชื่อ' }).min(1, 'ต้องระบุชื่อ'),
  email: z.email({ error: 'อีเมลไม่ถูกต้อง' }),
  phone: z.coerce
    .string()
    .regex(/^0[689]\d{8}$/, 'เบอร์มือถือต้องมี 10 หลัก ขึ้นต้นด้วย 06, 08 หรือ 09'),
  province: z.string().optional(),
});

export type Customer = z.infer<typeof customerSchema>;

export const customerColumns = {
  name: ['ชื่อ', 'ชื่อ-นามสกุล', 'Name'],
  email: ['อีเมล', 'E-mail', 'Email'],
  phone: ['เบอร์โทร', 'โทรศัพท์', 'Phone'],
  province: ['จังหวัด', 'Province'],
};
