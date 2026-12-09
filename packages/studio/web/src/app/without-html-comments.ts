interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
}

const HTML_COMMENT = /^<!--[\s\S]*?-->$/;

/** A remark plugin: an HTML comment in a markdown value is for the author, so Rendered leaves it out. */
export default function withoutHtmlComments() {
  return withoutComments;
}

function withoutComments(node: MarkdownNode): void {
  node.children = node.children?.filter((child) => !(child.type === "html" && HTML_COMMENT.test(String(child.value))));
  node.children?.forEach(withoutComments);
}
