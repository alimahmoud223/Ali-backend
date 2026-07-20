import test from 'node:test';
import assert from 'node:assert/strict';
import { collectAgentArtifacts } from '../src/ai/services/aiAssistant.service.js';

test('collectAgentArtifacts builds structured cards from agent retrieval trace', () => {
  const artifacts = collectAgentArtifacts({
    trace: [
      {
        action: { tool: 'retrieve_context' },
        observation: {
          result: {
            contextText: 'Context for pizza',
            matches: [
              {
                sourceType: 'restaurant',
                data: { _id: 'rest-1', name: 'Pizza House', location: 'Cairo' },
              },
              {
                sourceType: 'product',
                data: { _id: 'prod-1', name: 'Margherita', price: 120 },
              },
            ],
          },
        },
      },
    ],
  });

  assert.equal(artifacts.contextText, 'Context for pizza');
  assert.equal(artifacts.matches.length, 2);
  assert.equal(artifacts.restaurants.length, 1);
  assert.equal(artifacts.products.length, 1);
});
