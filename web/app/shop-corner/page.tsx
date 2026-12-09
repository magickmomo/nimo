import type {Metadata} from "next";
import ShopCornerPreview from "./shop-corner-preview";

export const metadata:Metadata={
  title:"The shop corner · Nimo’s Garden",
  description:"A small, visual-only study of a cosier corner of Nimo’s Garden.",
  robots:{index:false,follow:false},
};

export default function ShopCornerPage(){return <ShopCornerPreview/>;}
