import { Router } from 'express';
import { z } from 'zod';
import { GATE_IDS } from '@qvanta/types';
import { AppError } from '../../lib/errors';
import { chatWithTutor } from './tutor.service';
import { runInstantTutorProof } from './instant-tutor';

export const tutorRouter = Router();

const gateSchema = z.object({
  gate: z.enum(GATE_IDS),
  qubit: z.number().int().min(0),
  timestep: z.number().int().min(0),
  target: z.number().int().min(0).optional(),
  target2: z.number().int().min(0).optional(),
  parameter: z.number().optional(),
});

const circuitSchema = z.object({
  id: z.string().optional(),
  ownerId: z.string().optional(),
  qubits: z.number().int().min(1).max(8),
  timesteps: z.number().int().min(1).max(64),
  operations: z.array(gateSchema),
  createdAt: z.string().optional(),
});

const moduleContextSchema = z.object({
  id: z.string().max(120).optional(),
  title: z.string().min(1).max(240),
  content: z.string().max(12000).optional(),
});

const historySchema = z.array(
  z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(8000),
  })
);

const chatSchema = z.object({
  prompt: z.string().min(1).max(4000),
  circuit: circuitSchema.optional(),
  moduleContext: moduleContextSchema.optional(),
  history: historySchema.optional(),
});

tutorRouter.get('/proof', async (_req, res, next) => {
  try {
    res.status(200).json(runInstantTutorProof());
  } catch (err) {
    next(err);
  }
});

tutorRouter.post('/chat', async (req, res, next) => {
  try {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.validation('Invalid tutor request', parsed.error.flatten());
    }

    const result = await chatWithTutor({
      prompt: parsed.data.prompt,
      circuit: parsed.data.circuit,
      moduleContext: parsed.data.moduleContext,
      history: parsed.data.history,
    });

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});
