const runs = [
  {
    "key": "buggyDefault",
    "checks": [
      {
        "name": "Page loads without browser errors",
        "page": "/",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Required page text",
        "page": "/",
        "field": "",
        "status": "failed"
      },
      {
        "name": "Required field is visible",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Page loads without browser errors",
        "page": "/checkout",
        "field": "",
        "status": "failed"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/checkout",
        "field": "address",
        "status": "skipped"
      },
      {
        "name": "Blur malformed email without browser errors",
        "page": "/",
        "field": "email",
        "status": "skipped"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/",
        "field": "email",
        "status": "skipped"
      },
      {
        "name": "Required field is visible",
        "page": "/checkout",
        "field": "address",
        "status": "passed"
      }
    ],
    "findings": [
      {
        "page": "/",
        "verdict": "reproduced",
        "kind": "textContains",
        "steps": [
          "navigate"
        ],
        "captures": 4
      },
      {
        "page": "/checkout",
        "verdict": "reproduced",
        "kind": "noFailedRequests",
        "steps": [
          "navigate"
        ],
        "captures": 4
      }
    ]
  },
  {
    "key": "buggyAll",
    "checks": [
      {
        "name": "Page loads without browser errors",
        "page": "/",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Required page text",
        "page": "/",
        "field": "",
        "status": "failed"
      },
      {
        "name": "Required field is visible",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Page loads without browser errors",
        "page": "/checkout",
        "field": "",
        "status": "failed"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/checkout",
        "field": "address",
        "status": "failed"
      },
      {
        "name": "Blur malformed email without browser errors",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Required field is visible",
        "page": "/checkout",
        "field": "address",
        "status": "passed"
      }
    ],
    "findings": [
      {
        "page": "/",
        "verdict": "reproduced",
        "kind": "textContains",
        "steps": [
          "navigate"
        ],
        "captures": 4
      },
      {
        "page": "/checkout",
        "verdict": "reproduced",
        "kind": "noFailedRequests",
        "steps": [
          "navigate"
        ],
        "captures": 4
      }
    ]
  },
  {
    "key": "cleanDefault",
    "checks": [
      {
        "name": "Page loads without browser errors",
        "page": "/",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Required page text",
        "page": "/",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Required field is visible",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Page loads without browser errors",
        "page": "/checkout",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/checkout",
        "field": "address",
        "status": "skipped"
      },
      {
        "name": "Blur malformed email without browser errors",
        "page": "/",
        "field": "email",
        "status": "skipped"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/",
        "field": "email",
        "status": "skipped"
      },
      {
        "name": "Required field is visible",
        "page": "/checkout",
        "field": "address",
        "status": "passed"
      }
    ],
    "findings": []
  },
  {
    "key": "cleanAll",
    "checks": [
      {
        "name": "Page loads without browser errors",
        "page": "/",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Required page text",
        "page": "/",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Required field is visible",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Page loads without browser errors",
        "page": "/checkout",
        "field": "",
        "status": "passed"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/checkout",
        "field": "address",
        "status": "passed"
      },
      {
        "name": "Blur malformed email without browser errors",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Blur empty required field without browser errors",
        "page": "/",
        "field": "email",
        "status": "passed"
      },
      {
        "name": "Required field is visible",
        "page": "/checkout",
        "field": "address",
        "status": "passed"
      }
    ],
    "findings": []
  }
]