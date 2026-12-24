import type {
  ICredentialTestFunctions,
  ICredentialsDecrypted,
  IHookFunctions,
  IDataObject,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
  INodeCredentialTestResult,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { verifyAnsvisorWebhook } from './shared/webhookSignature';

const supportedEvents = new Set([
  'opportunity.sent',
  'daily_pulse.created',
  'action_task.sent',
  'content_draft.sent',
  'tracking_run.completed',
  'webhook.test',
]);

type RawWebhookRequest = {
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  rawBody?: Buffer;
  readRawBody?: () => Promise<void>;
};

export class AnsvisorTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Ansvisor Trigger',
    name: 'ansvisorTrigger',
    icon: { light: 'file:../../icons/ansvisor.svg', dark: 'file:../../icons/ansvisor.dark.svg' },
    group: ['trigger'],
    version: 1,
    subtitle: 'On webhook event',
    description: 'Start a workflow when Ansvisor sends a brand webhook',
    defaults: { name: 'Ansvisor Trigger' },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: 'ansvisorWebhookSecretApi', required: true, testedBy: 'ansvisorWebhookSecretTest' }],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'ansvisor',
      },
    ],
    properties: [
      {
        displayName: 'Webhook URL',
        name: 'webhookUrlNotice',
        type: 'notice',
        default: '',
        description:
          'Copy the Production URL after activating this workflow into the webhook URL for the matching Ansvisor brand',
      },
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        return false;
      },
      async create(this: IHookFunctions): Promise<boolean> {
        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        return true;
      },
    },
  };

  methods = {
    credentialTest: {
      async ansvisorWebhookSecretTest(
        this: ICredentialTestFunctions,
        credential: ICredentialsDecrypted,
      ): Promise<INodeCredentialTestResult> {
        const secret = (credential.data as IDataObject).webhookSecret;
        if (typeof secret !== 'string' || secret.length === 0) {
          return {
            status: 'Error',
            message: 'A webhook secret is required',
          };
        }

        return {
          status: 'OK',
          message: 'Webhook secret is configured; Ansvisor will verify it on delivery',
        };
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const request = this.getRequestObject() as unknown as RawWebhookRequest;
    const response = this.getResponseObject();

    const reject = (statusCode: number): IWebhookResponseData => {
      response.writeHead(statusCode, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Unauthorized' }));
      return { noWebhookResponse: true };
    };

    let credentials: { webhookSecret?: string };
    try {
      credentials = await this.getCredentials('ansvisorWebhookSecretApi');
    } catch {
      return reject(401);
    }

    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(401);

    const payload = body as Record<string, unknown>;
    const event = typeof payload.event === 'string' ? payload.event : '';
    if (!supportedEvents.has(event)) return reject(401);

    const receivedSecret = request.headers['x-webhook-secret'];
    const signature = request.headers['x-ansvisor-signature'];

    if (typeof receivedSecret !== 'string' || (signature !== undefined && typeof signature !== 'string')) {
      return reject(401);
    }

    let rawBody: Buffer | undefined;
    if (event === 'content_draft.sent') {
      try {
        if (!request.rawBody && request.readRawBody) {
          await request.readRawBody();
        }
      } catch {
        return reject(401);
      }
      if (Buffer.isBuffer(request.rawBody)) {
        rawBody = request.rawBody;
      }
    }

    const verified = verifyAnsvisorWebhook({
      event,
      secret: credentials.webhookSecret ?? '',
      receivedSecret,
      rawBody,
      signature: typeof signature === 'string' ? signature : undefined,
    });

    if (!verified) return reject(401);

    // Do not forward request headers: they contain the shared secret and signature.
    return {
      workflowData: [
        this.helpers.returnJsonArray([
          {
            event,
            payload,
          },
        ]),
      ],
    };
  }
}
