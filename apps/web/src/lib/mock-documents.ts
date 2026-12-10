export type Document = {
  id: string;
  name: string;
  size: string;
  type: string;
  status?: "awaiting-upload";
};

export const mockDocuments: Document[] = [
  {
    id: "doc-1",
    name: "Annual Report 2025.pdf",
    size: "2.4 MB",
    type: "PDF",
  },
  {
    id: "doc-2",
    name: "Product Guide.pdf",
    size: "1.2 MB",
    type: "PDF",
  },
  {
    id: "doc-3",
    name: "Refund Policy.pdf",
    size: "840 KB",
    type: "PDF",
  },
];
