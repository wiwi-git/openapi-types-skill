// 이 파일은 openapi-types 스킬의 gen.mjs가 생성했습니다. 직접 수정하지 마세요.
// generator: gen.mjs 1.0.0
// source-sha256: 8b17661406ebd4fd1ca4f2afce184df6875eaf3f29db1270e2465234015e2589
// openapi: 3.0.3

export interface paths {
    "/pets": {
        /**
         * List pets
         * operationId: listPets
         */
        get: {
            parameters: {
                query?: {
                    /** How many items to return */
                    limit?: number;
                    status?: components["schemas"]["PetStatus"];
                };
                header?: {
                    /** Distributed tracing id */
                    traceId?: components["parameters"]["TraceId"];
                };
            };
            responses: {
                /** A paged array of pets */
                "200": {
                    headers: {
                        /** Link to the next page */
                        "x-next"?: string;
                        /** Requests left in the window */
                        "X-Rate-Limit": components["headers"]["RateLimit"];
                    };
                    content: {
                        "application/json": components["schemas"]["Pet"][];
                    };
                };
                /** Unexpected error */
                default: components["responses"]["Error"];
            };
        };
        /**
         * Create a pet
         * operationId: createPet
         */
        post: {
            /** Pet to add to the store */
            requestBody: components["requestBodies"]["NewPetBody"];
            responses: {
                /** Created */
                "201": {
                    content: {
                        "application/json": components["schemas"]["Pet"];
                    };
                };
                /** Unexpected error */
                "400": components["responses"]["Error"];
            };
        };
    };
    "/pets/{petId}": {
        /** operationId: showPetById */
        get: {
            parameters: {
                path: {
                    /** The id of the pet */
                    petId: string;
                };
            };
            responses: {
                /** Not found */
                "404": {
                    content?: never;
                };
                /** Expected response to a valid request */
                "200": {
                    content: {
                        "application/json": components["schemas"]["Pet"];
                    };
                };
            };
        };
        /**
         * operationId: updatePet
         * @deprecated
         */
        patch: {
            parameters: {
                path: {
                    /** The id of the pet */
                    petId: string;
                };
            };
            requestBody: {
                content: {
                    "application/merge-patch+json": {
                        name?: string;
                        tag?: string | null;
                    };
                };
            };
            responses: {
                /** Updated */
                "204": {
                    content?: never;
                };
            };
        };
        /** operationId: deletePet */
        delete: {
            parameters: {
                header: {
                    "X-Request-Id": string;
                };
                path: {
                    /** The id of the pet */
                    petId: string;
                };
            };
            responses: {
                /** Deleted */
                "204": {
                    content?: never;
                };
            };
        };
    };
}

export interface components {
    schemas: {
        /** A pet in the store */
        Pet: {
            id: number;
            name: string;
            tag?: string | null;
            status?: components["schemas"]["PetStatus"];
            kind: components["schemas"]["Cat"] | components["schemas"]["Dog"];
            owner?: components["schemas"]["Person"] | null;
            attributes?: {
                [key: string]: string;
            };
            extra?: {
                [key: string]: unknown;
            };
            scores?: number[];
            photoUrls?: (string | number)[];
            createdAt?: string;
        };
        PetStatus: "available" | "pending" | "sold";
        Cat: {
            type: "cat";
            indoor?: boolean;
        };
        Dog: {
            type: "dog";
            barkVolume?: 1 | 2 | 3;
        };
        Person: {
            name: string;
            email?: string;
        };
        Employee: components["schemas"]["Person"] & {
            employeeId: string;
        };
        Labels: {
            primary?: string;
            [key: string]: number | string | undefined;
        };
        Closed: Record<string, never>;
        Error: {
            code: number;
            message: string;
        };
    };
    responses: {
        /** Unexpected error */
        Error: {
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: {
        /** Distributed tracing id */
        TraceId: string;
    };
    requestBodies: {
        /** Pet to add to the store */
        NewPetBody: {
            content: {
                "application/json": {
                    name: string;
                    tag?: string;
                };
            };
        };
    };
    headers: {
        /** Requests left in the window */
        RateLimit: number;
    };
}
