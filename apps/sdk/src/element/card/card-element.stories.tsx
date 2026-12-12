// Storybook stories for the combined card element, including a typing interaction and a failed collect.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, userEvent, within } from "storybook/test";

import { CardElement } from "./card-element.jsx";

const meta = {
  title: "element/CardElement",
  component: CardElement,
  args: { onChange: () => undefined },
  render: (args) => (
    <div className="w-96 p-4">
      <CardElement {...args} />
    </div>
  ),
} satisfies Meta<typeof CardElement>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Typing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("textbox", { name: "Card number" }), "4242424242424242");
    await expect(canvas.getByRole("textbox", { name: "Card number" })).toHaveValue(
      "4242 4242 4242 4242",
    );
  },
};

export const IncompleteOnBlur: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const number = canvas.getByRole("textbox", { name: "Card number" });
    await userEvent.type(number, "4242");
    await fireEvent.blur(number);
    await expect(number).toHaveAttribute("aria-invalid", "true");
  },
};
