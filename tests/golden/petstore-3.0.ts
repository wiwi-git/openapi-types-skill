// 이 파일은 openapi-types 스킬의 gen.mjs가 생성했습니다. 직접 수정하지 마세요.
// generator: gen.mjs 2.1.0
// source-sha256: 25735e5193e56561e243d609dba96e480305ced477684b341bc9dc99c3670dce
// openapi: 3.0.3

export interface paths {
    "/pets": {
        /** List pets */
        get: operations["listPets"];
        /** Create a pet */
        post: operations["createPet"];
    };
    "/pets/{petId}": {
        get: operations["showPetById"];
        /** Replace a pet */
        put: operations["replacePet"];
        /** @deprecated */
        patch: operations["updatePet"];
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
            kind: components["schemas"]["Cat"] & {
                type: "cat";
            } | components["schemas"]["Dog"] & {
                type: "dog";
            };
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
            /** Only sent on create/update */
            password?: string;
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

/** 응답 본문용 스키마: writeOnly 속성을 뺀 모양. readOnly/writeOnly 때문에 모양이 달라지는 스키마만 있습니다. */
export interface readSchemas {
    /** A pet in the store */
    Pet: {
        id: number;
        name: string;
        tag?: string | null;
        status?: components["schemas"]["PetStatus"];
        kind: components["schemas"]["Cat"] & {
            type: "cat";
        } | components["schemas"]["Dog"] & {
            type: "dog";
        };
        owner?: readSchemas["Person"] | null;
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
    Person: {
        name: string;
        email?: string;
    };
    Employee: readSchemas["Person"] & {
        employeeId: string;
    };
}

/** 요청 본문용 스키마: readOnly 속성을 뺀 모양. readOnly/writeOnly 때문에 모양이 달라지는 스키마만 있습니다. */
export interface writeSchemas {
    /** A pet in the store */
    Pet: {
        id: number;
        name: string;
        tag?: string | null;
        status?: components["schemas"]["PetStatus"];
        kind: components["schemas"]["Cat"] & {
            type: "cat";
        } | components["schemas"]["Dog"] & {
            type: "dog";
        };
        owner?: components["schemas"]["Person"] | null;
        attributes?: {
            [key: string]: string;
        };
        extra?: {
            [key: string]: unknown;
        };
        scores?: number[];
        photoUrls?: (string | number)[];
    };
}

export interface operations {
    /** List pets */
    listPets: {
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
                    "application/json": readSchemas["Pet"][];
                };
            };
            /** Unexpected error */
            default: components["responses"]["Error"];
        };
    };
    /** Create a pet */
    createPet: {
        /** Pet to add to the store */
        requestBody: components["requestBodies"]["NewPetBody"];
        responses: {
            /** Created */
            "201": {
                content: {
                    "application/json": readSchemas["Pet"];
                };
            };
            /** Unexpected error */
            "400": components["responses"]["Error"];
        };
    };
    showPetById: {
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
                    "application/json": readSchemas["Pet"];
                };
            };
        };
    };
    /** Replace a pet */
    replacePet: {
        parameters: {
            path: {
                /** The id of the pet */
                petId: string;
            };
        };
        requestBody: {
            content: {
                "application/json": writeSchemas["Pet"];
            };
        };
        responses: {
            /** Replaced */
            "200": {
                content: {
                    "application/json": readSchemas["Pet"];
                };
            };
        };
    };
    /** @deprecated */
    updatePet: {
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
}
